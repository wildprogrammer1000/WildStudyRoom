import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openCheers, visitFor } from "./cheers.ts";
import {
  CAPACITY,
  DURATIONS,
  HISTORY_PAGE_SIZE,
  type HistoryPage,
  type Receipt,
  type RoomState,
  type SeatInfo,
} from "../lib/room.ts";

export type Guest = { key: string; number: string };
export type Change = { kind: "enter"; seat: number; minutes: number } | { kind: "leave"; id: string };

const receiptFields = `
  id, seat, minutes, started_at AS startedAt, ends_at AS endsAt,
  NULLIF(closed_at, ends_at) AS leftAt`;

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
    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY,
      guest_key TEXT NOT NULL,
      seat INTEGER NOT NULL CHECK (seat BETWEEN 1 AND ${CAPACITY}),
      minutes INTEGER NOT NULL CHECK (minutes IN (${DURATIONS.join(", ")})),
      started_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL CHECK (ends_at = started_at + minutes * 60000),
      closed_at INTEGER CHECK (closed_at IS NULL OR closed_at BETWEEN started_at AND ends_at)
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS open_seat ON receipts(seat) WHERE closed_at IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS open_guest ON receipts(guest_key) WHERE closed_at IS NULL;
    CREATE INDEX IF NOT EXISTS guest_history ON receipts(guest_key, started_at, id);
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
  const leave = db.prepare(`
    UPDATE receipts SET closed_at = MAX(started_at, ?)
    WHERE id = ? AND guest_key = ? AND closed_at IS NULL AND ends_at > ?
  `);
  const current = db.prepare(`
    SELECT ${receiptFields}, guest_key = ? AS mine
    FROM receipts WHERE closed_at IS NULL AND ends_at > ? ORDER BY seat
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
    for (const { mine, ...receipt } of rows) {
      if (mine) {
        state.active = receipt as Receipt;
        state.cheers = cheers.inbox(state.active.id);
      }
    }
    return state;
  }

  function room(guest: Guest, now: number, change?: Change): RoomState | { error: string } {
    if (!change) return readRoom(guest, now);
    // Serialize release + acquisition even across processes. Partial unique
    // indexes guarantee one open receipt per seat and per guest.
    db.exec("BEGIN IMMEDIATE");
    try {
      let changed: number | bigint;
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
      } else {
        // Never let a stale tab end a different, newer session.
        changed = leave.run(now, change.id, guest.key, now).changes;
      }
      cheers.purge(now);
      const state = readRoom(guest, now);
      db.exec("COMMIT");
      if (changed) return state;
      if (change.kind === "leave") return { error: "이미 종료된 이용 기록이에요." };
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
