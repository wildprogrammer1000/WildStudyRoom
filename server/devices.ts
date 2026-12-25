import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { DatabaseSync, StatementSync } from "node:sqlite";
import { json, readBody } from "./api.ts";
import { guestNumber } from "./guest.ts";
import type { Guest } from "./store.ts";

const year = 365 * 24 * 60 * 60 * 1000;
const random = () => randomBytes(32).toString("base64url");
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const lookups = new WeakMap<DatabaseSync, StatementSync>();

export function ensureDevices(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS device_grants (
      owner TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('link', 'recovery')),
      token_hash TEXT NOT NULL UNIQUE,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (owner, kind)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS device_grant_expiry ON device_grants(expires_at);
    CREATE TABLE IF NOT EXISTS linked_devices (
      cookie_hash TEXT PRIMARY KEY,
      owner TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS linked_device_expiry ON linked_devices(expires_at);
  `);
}

// Keep existing receipt owners unchanged. Every new device gets an independent
// HttpOnly cookie; neither the cookie nor the one-use QR secret is stored here.
export function resolveGuest(db: DatabaseSync, guest: Guest): Guest {
  let lookup = lookups.get(db);
  if (!lookup) {
    lookup = db.prepare("SELECT owner FROM linked_devices WHERE cookie_hash = ? AND expires_at > ?");
    lookups.set(db, lookup);
  }
  const key = lookup.get(guest.key, Date.now())?.owner;
  if (typeof key !== "string") return guest;
  return { key, number: guestNumber(key) };
}

export async function deviceApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  db: DatabaseSync,
  guest: Guest,
  secure: boolean,
) {
  const fail = (status: number, error: string) => json(res, status, { error });
  if (req.method !== "POST") return fail(405, "지원하지 않는 요청 방식이에요.");
  const path = url.pathname;
  if (!["/api/devices/issue", "/api/devices/revoke", "/api/devices/redeem"].includes(path)) {
    return fail(404, "요청한 경로를 찾을 수 없어요.");
  }
  const { kind, token } = (await readBody(req).catch(() => null)) ?? {};
  if (kind !== "link" && kind !== "recovery") return fail(400, "QR 종류를 확인해 주세요.");
  const now = Date.now();

  if (path === "/api/devices/issue") {
    const secret = random();
    const expiresAt = now + (kind === "link" ? 5 * 60000 : year);
    db.prepare("DELETE FROM device_grants WHERE expires_at <= ?").run(now);
    db.prepare("DELETE FROM linked_devices WHERE expires_at <= ?").run(now);
    db.prepare(
      `
      INSERT INTO device_grants(owner, kind, token_hash, expires_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner, kind) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at
    `,
    ).run(guest.key, kind, digest(secret), expiresAt);
    return json(res, 200, { kind, token: secret, now, expiresAt });
  }
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return fail(400, "올바른 QR 코드가 아니에요.");
  }
  const hash = digest(token);
  if (path === "/api/devices/revoke") {
    db.prepare("DELETE FROM device_grants WHERE owner = ? AND kind = ? AND token_hash = ?").run(
      guest.key,
      kind,
      hash,
    );
    return json(res, 200, { ok: true });
  }

  // Consume and install the mapping in one transaction. A rejected scan must
  // never use up a valid code or orphan an existing profile or receipts.
  const cookie = random();
  db.exec("BEGIN IMMEDIATE");
  try {
    const owner = db
      .prepare(
        `
      DELETE FROM device_grants WHERE kind = ? AND token_hash = ? AND expires_at > ? RETURNING owner
    `,
      )
      .get(kind, hash, now)?.owner;
    if (typeof owner !== "string") {
      db.exec("ROLLBACK");
      return fail(410, "이미 사용했거나 유효하지 않은 QR이에요. 새 QR을 발급해 주세요.");
    }
    if (guest.key === owner) {
      db.exec("ROLLBACK");
      return fail(409, "이미 같은 사용자로 연결되어 있어요. 다른 기기에서 열어 주세요.");
    }
    if (db.prepare("SELECT 1 FROM receipts WHERE guest_key = ? LIMIT 1").get(guest.key)) {
      db.exec("ROLLBACK");
      return fail(409, "이 브라우저에 공부 기록이 있어요. 기록이 없는 다른 브라우저에서 열어 주세요.");
    }
    if (db.prepare("SELECT 1 FROM guest_profiles WHERE guest_key = ?").get(guest.key)) {
      db.exec("ROLLBACK");
      return fail(409, "이 브라우저에 설정한 닉네임이 있어요. 다른 브라우저에서 열어 주세요.");
    }
    if (db.prepare("SELECT 1 FROM inquiries WHERE guest_key=? LIMIT 1").get(guest.key)) {
      db.exec("ROLLBACK");
      return fail(409, "이 브라우저에 문의 내역이 있어요. 다른 브라우저에서 열어 주세요.");
    }
    db.prepare("DELETE FROM users WHERE guest_key=?").run(guest.key);
    db.prepare("INSERT INTO linked_devices(cookie_hash, owner, expires_at) VALUES (?, ?, ?)").run(
      digest(cookie),
      owner,
      now + year,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const name = secure ? "__Host-study_guest" : "study_guest";
  res.setHeader(
    "Set-Cookie",
    `${name}=${cookie}; Max-Age=${year / 1000}; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
  );
  json(res, 200, { ok: true });
}
