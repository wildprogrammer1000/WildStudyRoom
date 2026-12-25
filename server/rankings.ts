import type { DatabaseSync } from "node:sqlite";
import { periods, periodBounds, type Period, type Rankings } from "../lib/rankings.ts";
import { guestNumber } from "./guest.ts";
import type { Guest } from "./store.ts";

export function openRankings(db: DatabaseSync) {
  // Each booking is at most 12 hours, so at most one KST midnight can
  // separate admission from the start of a day, week or month.
  const scores = db.prepare(`
    SELECT r.guest_key, p.nickname,
      CAST(SUM(MAX(0,
        MIN($now, COALESCE(r.closed_at, r.ends_at), COALESCE(r.rest_started_at, r.ends_at))
        - MAX(r.started_at, $start)
        - CASE WHEN r.started_at < $start THEN r.rest_after_midnight_ms ELSE r.rest_ms END
      )) / 1000 AS INTEGER) AS seconds
    FROM receipts AS r INDEXED BY visit_end
    LEFT JOIN guest_profiles AS p ON p.guest_key = r.guest_key
    WHERE COALESCE(r.closed_at, r.ends_at) > $start AND r.started_at < $now
      AND r.rest_ms IS NOT NULL
    GROUP BY r.guest_key
    HAVING seconds > 0
    ORDER BY seconds DESC, r.guest_key
  `);

  function read(guest: Guest, period: Period, now: number): Rankings {
    const { start, end } = periodBounds(period, now);
    const entries: Rankings["entries"] = [];
    const me: Rankings["me"] = { seconds: 0, rank: null, gap: null };
    let count = 0;
    let rank = 0;
    let previous = 0;
    let gap: number | null = null;
    for (const row of scores.iterate({ $start: start, $now: now })) {
      const seconds = Number(row.seconds);
      const mine = row.guest_key === guest.key;
      count++;
      if (previous !== seconds) {
        rank = count;
        gap = previous ? previous - seconds : null;
        previous = seconds;
      }
      if (mine) {
        me.seconds = seconds;
        me.rank = rank;
        me.gap = gap;
      }
      if (count <= periods[period].limit) {
        entries.push({
          rank, guest: guestNumber(String(row.guest_key)), seconds, mine,
          ...(typeof row.nickname === "string" && { nickname: row.nickname }),
        });
      }
    }
    return { period, start, end, now, count, entries, me };
  }

  return { read };
}
