import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  advance,
  createTimer,
  isFreshStart,
  isTimerState,
  sourcePattern,
  updateTimer,
  type TimerSnapshot,
  type TimerState,
} from "../lib/pomodoro.ts";

// Import only known fields from the old local streamer clock, once per owner.
// Rebase a running timer to server time instead of trusting a client deadline.
function initialState(value: unknown, now: number): TimerState | null {
  if (value === undefined) return createTimer();
  if (!isTimerState(value) || value.completed > 1_000_000) return null;
  const {
    phase,
    completed,
    durations: { focus, short },
    firstFocusSeconds,
    remainingMs,
    deadline,
  } = value;
  return {
    phase,
    completed,
    durations: { focus, short },
    firstFocusSeconds,
    remainingMs,
    deadline: deadline === null ? null : now + remainingMs,
  };
}

function ownerId(authorization?: string) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization ?? "")?.[1];
  return token ? createHash("sha256").update(token).digest("hex") : null;
}

export function openTimers(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS broadcast_timers (
      owner TEXT PRIMARY KEY,
      source TEXT NOT NULL UNIQUE,
      revision INTEGER NOT NULL DEFAULT 0,
      state TEXT NOT NULL
    ) STRICT;
  `);
  const bySource = db.prepare("SELECT source, revision, state FROM broadcast_timers WHERE source = ?");
  const byOwner = db.prepare("SELECT source FROM broadcast_timers WHERE owner = ?");
  const insert = db.prepare(
    "INSERT OR IGNORE INTO broadcast_timers(owner, source, state) VALUES (?, ?, ?)",
  );
  const write = db.prepare(`
    UPDATE broadcast_timers SET state = ?, revision = revision + 1
    WHERE owner = ? AND source = ? AND revision = ?
  `);

  function read(source: string, now = Date.now()): TimerSnapshot | null {
    if (!sourcePattern.test(source)) return null;
    const row = bySource.get(source);
    if (!row) return null;
    return {
      source,
      revision: Number(row.revision),
      now,
      state: advance(JSON.parse(String(row.state)), now),
    };
  }

  function lookup(authorization?: string) {
    const owner = ownerId(authorization);
    if (!owner) return null;
    const row = byOwner.get(owner);
    return { snapshot: row ? read(String(row.source)) : null };
  }

  function control(authorization: string | undefined, body: Record<string, unknown>, now = Date.now()) {
    const owner = ownerId(authorization);
    if (!owner) return { status: 401, error: "방송 제어 키가 필요해요." };
    const invalid = { status: 400, error: "타이머 설정을 확인해 주세요." };
    if (body.action === "open") {
      if (!byOwner.get(owner)) {
        const state = initialState(body.initial, now);
        if (!state) return invalid;
        insert.run(owner, randomBytes(24).toString("hex"), JSON.stringify(state));
      }
      return { snapshot: read(String(byOwner.get(owner)!.source), now)! };
    }
    const { source, revision, action } = body;
    if (typeof source !== "string" || !Number.isSafeInteger(revision)) return invalid;
    if (byOwner.get(owner)?.source !== source)
      return { status: 403, error: "이 타이머를 제어할 수 없어요." };
    const current = read(source, now)!;
    const stale = { status: 409, error: "다른 창에서 타이머가 변경됐어요. 다시 확인해 주세요." };
    if (current.revision !== revision) return stale;
    let state: TimerState;
    if (action === "configure") {
      const { focus, short } = (body.durations ?? {}) as Record<string, number>;
      try {
        state = createTimer({ focus, short }, body.firstFocusSeconds as number | undefined);
      } catch {
        return invalid;
      }
    } else if (action === "start" || action === "pause" || action === "skip" || action === "reset") {
      state = updateTimer(current.state, action, now);
    } else return invalid;
    if (!write.run(JSON.stringify(state), owner, source, revision).changes) return stale;
    const snapshot: TimerSnapshot = { source, now, revision: revision + 1, state };
    if (action === "start" && isFreshStart(current.state)) snapshot.started = true;
    if (action === "skip") snapshot.skipped = true;
    return { snapshot };
  }
  return { read, lookup, control };
}
