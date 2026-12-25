import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCheers, visitFor } from "./cheers.ts";
import { isValidStatus, normalizeStatus, STATUS_LIMIT } from "../lib/study-status.ts";
import {
  CAPACITY,
  DURATIONS,
  EXTENSION_MINUTES,
  MAX_VISIT_MINUTES,
  HISTORY_PAGE_SIZE,
  type HistoryPage,
  type Receipt,
  type RoomState,
  type SeatInfo,
} from "../lib/room.ts";

export type Guest = { key: string; number: string };
export type Change =
  | { kind: "enter"; seat: number; minutes: number }
  | { kind: "extend"; id: string; minutes: number; expectedEndsAt: number }
  | { kind: "leave"; id: string }
  | { kind: "status"; id: string; message: string };

const receiptFields = `
  id, seat, minutes, extended_minutes AS extendedMinutes, extension_count AS extensionCount,
  started_at AS startedAt, ends_at AS endsAt,
  NULLIF(closed_at, ends_at) AS leftAt`;

// The original CHECK restricted the entire visit to a single admission duration.
// Rebuild it atomically, retaining receipt IDs referenced by cheers and statuses.
function ensureReceipts(db: DatabaseSync) {
  db.exec("PRAGMA foreign_keys = OFF; BEGIN IMMEDIATE");
  try {
    const columns = db.prepare("PRAGMA table_info(receipts)").all();
    if (!columns.some((column) => column.name === "extended_minutes")) {
      db.exec(`
        CREATE TABLE receipts_next (
          id TEXT PRIMARY KEY,
          guest_key TEXT NOT NULL,
          seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND ${CAPACITY}),
          minutes INTEGER NOT NULL CHECK (minutes <= ${MAX_VISIT_MINUTES}),
          started_at INTEGER NOT NULL,
          ends_at INTEGER NOT NULL CHECK (ends_at = started_at + minutes * 60000),
          closed_at INTEGER CHECK (closed_at IS NULL OR closed_at BETWEEN started_at AND ends_at),
          extended_minutes INTEGER NOT NULL DEFAULT 0 CHECK (extended_minutes % 30 = 0),
          extension_count INTEGER NOT NULL DEFAULT 0 CHECK (extension_count >= 0),
          CHECK (minutes - extended_minutes IN (${DURATIONS.join(", ")})),
          CHECK (extended_minutes BETWEEN extension_count * 30 AND extension_count * 120)
        ) STRICT;
      `);
      if (columns.length) {
        db.exec(`
          INSERT INTO receipts_next(id, guest_key, seat, minutes, started_at, ends_at, closed_at)
          SELECT id, guest_key, seat, minutes, started_at, ends_at, closed_at FROM receipts;
          DROP TABLE receipts;
        `);
      }
      db.exec("ALTER TABLE receipts_next RENAME TO receipts");
      if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("Invalid receipt reference");
    }
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS open_seat ON receipts(seat) WHERE closed_at IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS open_guest ON receipts(guest_key) WHERE closed_at IS NULL;
      CREATE INDEX IF NOT EXISTS guest_history ON receipts(guest_key, started_at, id);
      COMMIT;
    `);
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON");
  }
}

export function openStore(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS app_versions (
      id INTEGER PRIMARY KEY,
      build_id TEXT NOT NULL CHECK (length(build_id) > 0),
      activated_at INTEGER NOT NULL
    ) STRICT;
  `);
  ensureReceipts(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS study_statuses (
      receipt_id TEXT PRIMARY KEY REFERENCES receipts(id),
      message TEXT NOT NULL,
      window_start INTEGER NOT NULL,
      writes INTEGER NOT NULL
    ) STRICT;
  `);

  const latestBuild = "SELECT build_id FROM app_versions ORDER BY id DESC LIMIT 1";
  const version = db.prepare(latestBuild);
  // Record transitions, including rollbacks, but not restarts of the same image.
  const activate = db.prepare(`
    INSERT INTO app_versions(build_id, activated_at)
    SELECT ?1, ?2 WHERE ?1 IS NOT (${latestBuild})
  `);
  const cheers = openCheers(db);
  const verify = db.prepare(`SELECT ${receiptFields} FROM receipts WHERE id = ?`);
  const expire = db.prepare(`
    UPDATE receipts SET closed_at = ends_at
    WHERE closed_at IS NULL AND ends_at <= ?
  `);
  const enter = db.prepare(`
    INSERT INTO receipts(id, guest_key, seat, minutes, started_at, ends_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
  `);
  // Compare with the time shown at confirmation: repeated or stale requests
  // must not book a second extension, even across linked devices.
  const extend = db.prepare(`
    UPDATE receipts
    SET minutes = minutes + $minutes, ends_at = ends_at + $minutes * 60000,
        extended_minutes = extended_minutes + $minutes, extension_count = extension_count + 1
    WHERE id = $id AND guest_key = $guest AND closed_at IS NULL
      AND ends_at > $now AND ends_at = $expected AND minutes + $minutes <= ${MAX_VISIT_MINUTES}
  `);
  const leave = db.prepare(`
    UPDATE receipts SET closed_at = MAX(started_at, ?)
    WHERE id = ? AND guest_key = ? AND closed_at IS NULL AND ends_at > ?
    RETURNING ${receiptFields}
  `);
  const statusOwner = db.prepare(`
    SELECT window_start, writes FROM receipts LEFT JOIN study_statuses ON receipt_id = id
    WHERE id = ? AND guest_key = ? AND closed_at IS NULL AND ends_at > ?
  `);
  const writeStatus = db.prepare(`
    INSERT INTO study_statuses(receipt_id, message, window_start, writes) VALUES (?, ?, ?, ?)
    ON CONFLICT(receipt_id) DO UPDATE SET
      message = excluded.message, window_start = excluded.window_start, writes = excluded.writes
  `);
  const purgeStatuses = db.prepare(`
    DELETE FROM study_statuses WHERE receipt_id NOT IN (
      SELECT id FROM receipts WHERE closed_at IS NULL AND ends_at > ?
    )
  `);
  const current = db.prepare(`
    SELECT ${receiptFields}, guest_key = ? AS mine, message AS status
    FROM receipts LEFT JOIN study_statuses ON receipt_id = id
    WHERE closed_at IS NULL AND ends_at > ? ORDER BY seat
  `);
  const page = db.prepare(`
    SELECT ${receiptFields} FROM receipts WHERE guest_key = ?
    ORDER BY started_at DESC, id DESC LIMIT ? OFFSET ?
  `);
  const totals = db.prepare(`
    SELECT COUNT(*) AS count,
      COALESCE(SUM(MAX(0, MIN(?, COALESCE(closed_at, ends_at)) - started_at)), 0) AS totalMs
    FROM receipts WHERE guest_key = ?
  `);
  const health = db.prepare("SELECT 1 FROM receipts LIMIT 1");
  const expiry = db.prepare(
    "SELECT MIN(ends_at) AS next FROM receipts WHERE closed_at IS NULL AND ends_at > ?",
  );

  function seats(rows: ReturnType<typeof current.all>): SeatInfo[] {
    return rows.map((row) => ({
      seat: Number(row.seat),
      endsAt: Number(row.endsAt),
      visit: visitFor(String(row.id)),
      ...(row.status ? { status: String(row.status) } : {}),
    }));
  }

  function readRoom(guest: Guest, now: number): RoomState {
    const rows = current.all(guest.key, now);
    const state: RoomState = {
      guest: guest.number,
      now,
      occupied: rows.map((row) => Number(row.seat)),
      seats: seats(rows),
      active: null,
      cheers: [],
    };
    for (const { mine, status, ...receipt } of rows) {
      if (mine) {
        state.active = receipt as Receipt;
        state.cheers = cheers.inbox(state.active.id);
      }
    }
    return state;
  }

  function purgeVisitData(now: number) {
    cheers.purge(now);
    purgeStatuses.run(now);
  }

  function room(
    guest: Guest,
    now: number,
    change?: Change,
  ): RoomState | { error: string; status?: number } {
    if (!change) return readRoom(guest, now);
    if (change.kind === "extend" && !EXTENSION_MINUTES.some((m) => m === change.minutes)) {
      return { status: 400, error: "연장 시간을 확인해 주세요." };
    }
    if (change.kind === "status" && !isValidStatus(change.message)) {
      return { status: 400, error: `공부 상태를 한 줄로 ${STATUS_LIMIT}자 이내로 입력해 주세요.` };
    }
    // Serialize release + acquisition even across processes. Partial unique
    // indexes guarantee one open receipt per seat and per guest.
    db.exec("BEGIN IMMEDIATE");
    try {
      let changed: number | bigint = 0;
      let checkedOut: Receipt | undefined;
      if (change.kind === "enter") {
        expire.run(now);
        changed = enter.run(
          randomUUID(),
          guest.key,
          change.seat,
          change.minutes,
          now,
          now + change.minutes * 60_000,
        ).changes;
      } else if (change.kind === "extend") {
        changed = extend.run({
          $minutes: change.minutes,
          $id: change.id,
          $guest: guest.key,
          $now: now,
          $expected: change.expectedEndsAt,
        }).changes;
      } else if (change.kind === "status") {
        // Match both owner and visit, even when a previous seat has been reused.
        const owner = statusOwner.get(change.id, guest.key, now);
        if (!owner) {
          db.exec("ROLLBACK");
          return { error: "현재 이용 중인 좌석을 확인해 주세요." };
        }
        // Limit rapid public broadcasts, counting clears as well as edits.
        const sameWindow = owner.window_start !== null && Number(owner.window_start) > now - 10_000;
        const writes = sameWindow ? Number(owner.writes) + 1 : 1;
        if (writes > 10) {
          db.exec("ROLLBACK");
          return { status: 429, error: "잠시 후 다시 공부 상태를 변경해 주세요." };
        }
        changed = writeStatus.run(
          change.id,
          normalizeStatus(change.message),
          sameWindow ? owner.window_start : now,
          writes,
        ).changes;
      } else {
        // Never let a stale tab end a different, newer session.
        checkedOut = leave.get(now, change.id, guest.key, now) as Receipt | undefined;
      }
      purgeVisitData(now);
      const state = readRoom(guest, now);
      db.exec("COMMIT");
      if (checkedOut) return { ...state, checkedOut };
      if (changed) return state;
      if (change.kind === "extend" && state.active?.id === change.id) {
        return {
          error:
            state.active.endsAt !== change.expectedEndsAt
              ? "퇴실 예정 시간이 변경됐어요. 다시 확인해 주세요."
              : "입실 후 최대 12시간까지 이용할 수 있어요.",
        };
      }
      if (change.kind === "extend" || change.kind === "leave")
        return { error: "이미 종료된 이용 기록이에요." };
      return {
        error: state.active
          ? "이미 이용 중인 좌석이 있어요."
          : "다른 분이 먼저 선택한 좌석이에요. 다른 자리를 골라 주세요.",
      };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function history(guest: Guest, now: number, offset: number): HistoryPage {
    db.exec("BEGIN");
    try {
      const items = page.all(guest.key, HISTORY_PAGE_SIZE, offset) as Receipt[];
      const summary = totals.get(now, guest.key)!;
      db.exec("COMMIT");
      return { now, items, count: Number(summary.count), totalMs: Number(summary.totalMs) };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    db,
    activateBuild: (buildId: string) => activate.run(buildId, Date.now()),
    currentBuild: () => version.get()?.build_id as string | undefined,
    cheers,
    purgeVisitData,
    verify: (id: string) => verify.get(id) as Receipt | undefined,
    seats: (now: number) => seats(current.all("", now)),
    room,
    history,
    nextExpiry: (now: number) => expiry.get(now)?.next as number | null,
    check: () => health.get(),
    close: () => db.close(),
  };
}

export type Store = ReturnType<typeof openStore>;
