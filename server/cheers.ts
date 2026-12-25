import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Cheer } from "../lib/room.ts";

// A public seat marker must not grant access to the receipt verification URL.
export function visitFor(id: string) {
  return createHash("sha256")
    .update("seat-visit:" + id)
    .digest("hex")
    .slice(0, 32);
}

export function openCheers(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cheers (
      id TEXT PRIMARY KEY,
      receipt_id TEXT NOT NULL REFERENCES receipts(id),
      sender_key TEXT NOT NULL,
      from_seat INTEGER,
      message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 60),
      sent_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS inbox ON cheers(receipt_id, sent_at DESC);
    CREATE INDEX IF NOT EXISTS sender_rate ON cheers(sender_key, sent_at DESC);
  `);
  const inbox = db.prepare(`
    SELECT id, from_seat AS fromSeat, message, sent_at AS sentAt
    FROM cheers WHERE receipt_id = ? ORDER BY sent_at DESC, rowid DESC LIMIT 20
  `);
  const purge = db.prepare(`
    DELETE FROM cheers WHERE receipt_id NOT IN (
      SELECT id FROM receipts WHERE closed_at IS NULL AND ends_at > ?
    )
  `);
  const target = db.prepare(`
    SELECT id, guest_key FROM receipts WHERE seat = ? AND closed_at IS NULL AND ends_at > ?
  `);
  const limited = db.prepare(`
    SELECT 1 FROM cheers WHERE sender_key = ? AND sent_at > ?
      AND (sent_at > ? OR receipt_id = ?) LIMIT 1
  `);
  const insert = db.prepare(`
    INSERT INTO cheers (id, receipt_id, sender_key, from_seat, message, sent_at)
    VALUES (?, ?, ?, (
      SELECT seat FROM receipts WHERE guest_key = ? AND closed_at IS NULL AND ends_at > ?
    ), ?, ?)
  `);

  function send(sender: string, seat: number, visit: string, message: string, now: number) {
    const text = message.trim();
    // Reject invisible-only content, line breaks, bidi overrides and control characters.
    if (
      !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(text) ||
      /[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(message) ||
      [...text].length > 60
    ) {
      return { status: 400, error: "응원 메시지를 한 줄로 1~60자 입력해 주세요." };
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = target.get(seat, now);
      if (!row || visitFor(String(row.id)) !== visit) {
        db.exec("ROLLBACK");
        return { status: 409, error: "좌석 이용자가 바뀌었어요. 다시 선택해 주세요." };
      }
      if (row.guest_key === sender) {
        db.exec("ROLLBACK");
        return { status: 403, error: "내 좌석에는 응원을 보낼 수 없어요." };
      }
      if (limited.get(sender, now - 60_000, now - 5_000, row.id)) {
        db.exec("ROLLBACK");
        return {
          status: 429,
          error: "잠시 후 다시 보내 주세요. 같은 좌석에는 1분에 한 번 보낼 수 있어요.",
        };
      }
      insert.run(randomUUID(), row.id, sender, sender, now, text, now);
      db.exec("COMMIT");
      return { recipient: String(row.guest_key) };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    send,
    inbox: (id: string) => inbox.all(id) as Cheer[],
    purge: (now: number) => purge.run(now),
  };
}
