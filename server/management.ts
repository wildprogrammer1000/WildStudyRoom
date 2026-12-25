import { randomBytes, createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BODY_LIMIT, PAGE_SIZE, TITLE_LIMIT, type Notice } from "../lib/management.ts";
import { DAY_MS, startOfKoreanDay } from "../lib/kst.ts";
import { nicknameError } from "../lib/nickname.ts";
import { openAdminAuth } from "./admin-auth.ts";
import { guestNumber } from "./guest.ts";
import { identify, json, readBody } from "./api.ts";
import type { RoomEvents } from "./events.ts";
import type { Store } from "./store.ts";

const noticeFields = "id, title, body, published, updated_at AS updatedAt";
const inquiryFields =
  "i.id, i.title, i.body, i.answer, i.created_at AS createdAt, i.answered_at AS answeredAt";
const inbox = `SELECT ${inquiryFields}, u.id AS userId,
    COALESCE(p.nickname, '사용자 ' || u.number) AS name
  FROM inquiries i JOIN users u ON u.guest_key=i.guest_key
  LEFT JOIN guest_profiles p ON p.guest_key=i.guest_key`;

export function openManagement(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guest_key TEXT NOT NULL UNIQUE,
      number TEXT NOT NULL, created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT, guest_key TEXT NOT NULL REFERENCES users(guest_key) ON DELETE CASCADE,
      title TEXT NOT NULL, body TEXT NOT NULL, answer TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL, answered_at INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inquiry_owner ON inquiries(guest_key, id DESC);
    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL,
      published INTEGER NOT NULL CHECK (published IN (0,1)), updated_at INTEGER NOT NULL
    ) STRICT;
  `);
  const add = db.prepare("INSERT INTO users(guest_key,number,created_at) VALUES (?,?,?)");
  const lookup = db.prepare("SELECT id FROM users WHERE guest_key=?");
  function register(key: string, now: number) {
    return lookup.get(key)?.id ?? add.run(key, guestNumber(key), now).lastInsertRowid;
  }
  // Import pre-dashboard guests without relying on their non-unique display numbers.
  const legacy = db.prepare(`
    SELECT guest_key, MIN(started_at) AS first FROM (
      SELECT guest_key, started_at FROM receipts
      UNION ALL SELECT guest_key, NULL FROM guest_profiles
    ) AS legacy
    WHERE NOT EXISTS (SELECT 1 FROM users WHERE guest_key=legacy.guest_key)
    GROUP BY guest_key
  `);
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const row of legacy.iterate()) register(String(row.guest_key), Number(row.first ?? Date.now()));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const published = db.prepare(
    `SELECT ${noticeFields} FROM notices WHERE published=1 ORDER BY updated_at DESC,id DESC LIMIT 5`,
  );
  return { authenticate: openAdminAuth(db), register, notices: () => published.all() as Notice[] };
}

function field(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text.length <= max &&
    /[^\s\p{Default_Ignorable_Code_Point}]/u.test(text) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\p{Bidi_Control}]/u.test(text)
    ? text
    : "";
}

export async function managementApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  store: Store,
  events: RoomEvents,
  origin?: string,
) {
  const { db, management } = store;
  const fail = (status: number, error: string) => json(res, status, { error });
  const ok = (value: unknown = { ok: true }) => json(res, 200, value);
  const missing = () => fail(404, "항목을 찾을 수 없어요. 새로고침해 주세요.");
  const invalid = () => fail(400, "입력 내용을 확인해 주세요.");
  const method = req.method;
  const admin = url.pathname.startsWith("/api/admin/");
  const route = admin ? url.pathname.slice(11) : "inquiries";
  const read = method === "GET";
  const auth = ["login", "password", "logout", "session"].includes(route);
  const methods =
    route === "session" || route === "overview"
      ? ["GET"]
      : auth
        ? ["POST"]
        : ["GET", "POST", "PATCH", "DELETE"];
  if (!methods.includes(method ?? "")) return fail(405, "지원하지 않는 요청 방식이에요.");
  const data = read ? {} : await readBody(req, 16384).catch(() => null);
  if (!data) return invalid();
  if (admin) {
    const session = await management.authenticate(req, res, origin, route, data);
    if ("error" in session) return fail(session.status, session.error);
    if (auth) return ok(session);
  }
  const guest = admin ? null : identify(req, store, origin?.startsWith("https:") ?? false, res);
  if (!admin && !guest) return fail(401, "사용자 쿠키가 필요해요.");
  const now = Date.now();
  const id = data.id;
  const creating = method === "POST";
  const deleting = method === "DELETE";
  const title = field(data.title, TITLE_LIMIT);
  const body = field(data.body, BODY_LIMIT);
  if (read) {
    if (route === "overview")
      return ok({
        users: db.prepare("SELECT COUNT(*) AS n FROM users").get()!.n,
        seats: store.seats(now).map((s) => s.seat),
        today: store.todayUsers(now),
        week: Array.from({ length: 7 }, (_, i) => {
          const date = now - (6 - i) * DAY_MS;
          return { date, users: store.todayUsers(i === 6 ? now : startOfKoreanDay(date) + DAY_MS - 1) };
        }),
        pending: db.prepare("SELECT COUNT(*) AS n FROM inquiries WHERE answered_at IS NULL").get()!.n,
        inquiries: db.prepare(inbox + " ORDER BY i.id DESC LIMIT 5").all(),
        notices: db
          .prepare(`SELECT ${noticeFields} FROM notices ORDER BY updated_at DESC,id DESC LIMIT 4`)
          .all(),
      });
    const page = Number(url.searchParams.get("page") ?? 1);
    const q = (url.searchParams.get("q") ?? "").trim();
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000 || q.length > 100) return invalid();
    function list(sql: string, order: string, ...args: (string | number)[]) {
      const count = db.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).get(...args)!.n;
      const items = db
        .prepare(`${sql} ORDER BY ${order} LIMIT ? OFFSET ?`)
        .all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);
      return ok({ items, count });
    }
    if (guest)
      return list(`SELECT ${inquiryFields} FROM inquiries i WHERE i.guest_key=?`, "i.id DESC", guest.key);
    if (route === "users")
      return list(
        `SELECT u.id,u.number,p.nickname,u.created_at AS createdAt,
      (SELECT COUNT(*) FROM receipts WHERE guest_key=u.guest_key) AS visits,
      (SELECT seat FROM receipts WHERE guest_key=u.guest_key AND closed_at IS NULL AND ends_at>?) AS seat
      FROM users u LEFT JOIN guest_profiles p ON p.guest_key=u.guest_key
      WHERE instr(lower(COALESCE(p.nickname,'') || ' ' || u.number || ' ' || u.id),lower(?))`,
        "u.id DESC",
        now,
        q,
      );
    if (route === "notices")
      return list(
        `SELECT ${noticeFields} FROM notices
      WHERE instr(lower(title || ' ' || body),lower(?))`,
        "updated_at DESC,id DESC",
        q,
      );
    if (route === "inquiries")
      return list(
        `${inbox} WHERE instr(lower(i.title || ' ' || i.body || ' ' ||
      COALESCE(p.nickname,u.number)), lower(?)) AND (?=0 OR i.answered_at IS NULL)`,
        "i.id DESC",
        q,
        Number(url.searchParams.get("pending") === "1"),
      );
    return missing();
  }
  if (!creating && (typeof id !== "number" || !Number.isSafeInteger(id))) return invalid();
  const rowId = typeof id === "number" ? id : 0;
  if (route === "notices") {
    if (!deleting && (!title || /[\r\n]/.test(title) || !body || typeof data.published !== "boolean"))
      return invalid();
    const published = Number(data.published);
    const result = deleting
      ? db.prepare("DELETE FROM notices WHERE id=?").run(rowId)
      : creating
        ? db
            .prepare("INSERT INTO notices(title,body,published,updated_at) VALUES (?,?,?,?)")
            .run(title, body, published, now)
        : db
            .prepare("UPDATE notices SET title=?,body=?,published=?,updated_at=? WHERE id=?")
            .run(title, body, published, now, rowId);
    if (!result.changes) return missing();
    events.announce(management.notices());
    return ok();
  }
  const user = db.prepare("SELECT guest_key FROM users WHERE id=?");
  if (route === "inquiries") {
    if (creating) {
      const key = guest?.key ?? (typeof data.userId === "number" && user.get(data.userId)?.guest_key);
      if (typeof key !== "string" || !title || !body || /[\r\n]/.test(title)) return invalid();
      if (
        guest &&
        Number(
          db
            .prepare("SELECT COUNT(*) AS n FROM inquiries WHERE guest_key=? AND created_at>?")
            .get(key, now - 3600000)!.n,
        ) >= 10
      )
        return fail(429, "문의는 한 시간에 10건까지 보낼 수 있어요.");
      management.register(key, now);
      db.prepare("INSERT INTO inquiries(guest_key,title,body,created_at) VALUES (?,?,?,?)").run(
        key,
        title,
        body,
        now,
      );
      events.notifyGuest(key, "inquiry");
      return ok();
    }
    const owner = db.prepare("SELECT guest_key,answered_at FROM inquiries WHERE id=?").get(rowId);
    if (!owner || (guest && owner.guest_key !== guest.key)) return missing();
    if (deleting) db.prepare("DELETE FROM inquiries WHERE id=?").run(rowId);
    else if (guest) {
      if (owner.answered_at != null) return fail(409, "답변이 등록된 문의는 수정할 수 없어요.");
      if (!title || /[\r\n]/.test(title) || !body) return invalid();
      db.prepare("UPDATE inquiries SET title=?,body=? WHERE id=?").run(title, body, rowId);
    } else {
      const answer = field(data.answer, BODY_LIMIT);
      if (!answer) return invalid();
      db.prepare("UPDATE inquiries SET answer=?,answered_at=? WHERE id=?").run(answer, now, rowId);
    }
    events.notifyGuest(String(owner.guest_key), "inquiry");
    return ok();
  }
  if (route !== "users") return missing();
  const key = creating ? randomBytes(32).toString("hex") : user.get(rowId)?.guest_key;
  if (typeof key !== "string") return missing();
  const name = typeof data.nickname === "string" ? data.nickname.normalize("NFC") : "";
  if (!deleting && nicknameError(name)) return fail(400, nicknameError(name));
  let invite: string | undefined;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (deleting) {
      if (
        db
          .prepare("SELECT 1 FROM receipts WHERE guest_key=? AND closed_at IS NULL AND ends_at>?")
          .get(key, now)
      ) {
        db.exec("ROLLBACK");
        return fail(409, "입실 중인 사용자는 퇴실 후 삭제할 수 있어요.");
      }
      db.prepare(
        "DELETE FROM cheers WHERE sender_key=? OR receipt_id IN (SELECT id FROM receipts WHERE guest_key=?)",
      ).run(key, key);
      db.prepare(
        "DELETE FROM study_statuses WHERE receipt_id IN (SELECT id FROM receipts WHERE guest_key=?)",
      ).run(key);
      db.prepare("DELETE FROM receipts WHERE guest_key=?").run(key);
      db.prepare("DELETE FROM device_grants WHERE owner=?").run(key);
      db.prepare("DELETE FROM linked_devices WHERE owner=?").run(key);
      db.prepare("DELETE FROM guest_profiles WHERE guest_key=?").run(key);
      db.prepare("DELETE FROM users WHERE id=?").run(rowId);
    } else {
      if (!store.profiles.save(key, name)) {
        db.exec("ROLLBACK");
        return fail(409, "이미 사용 중인 닉네임이에요.");
      }
      if (creating) {
        management.register(key, now);
        invite = randomBytes(32).toString("base64url");
        db.prepare("INSERT INTO device_grants(owner,kind,token_hash,expires_at) VALUES (?,'link',?,?)").run(
          key,
          createHash("sha256").update(invite).digest("hex"),
          now + 300000,
        );
      }
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  if (deleting) {
    events.notify(now, key);
    events.notifyGuest(key, "inquiry");
  } else events.notifyGuest(key, "profile");
  return ok({ invite });
}
