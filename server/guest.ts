import type { DatabaseSync } from "node:sqlite";

// The default four-digit label may collide, so ownership and
// preferences always use the full server-side key instead.
export function guestNumber(key: string) {
  return String(Number.parseInt(key.slice(0, 8), 16) % 10000).padStart(4, "0");
}

export function openProfiles(db: DatabaseSync) {
  // Only ASCII letters can vary in case in a validated nickname.
  db.exec(`
    CREATE TABLE IF NOT EXISTS guest_profiles (
      guest_key TEXT PRIMARY KEY,
      nickname TEXT NOT NULL COLLATE NOCASE UNIQUE
    ) STRICT;
  `);
  const lookup = db.prepare("SELECT nickname FROM guest_profiles WHERE guest_key = ?");
  const taken = "SELECT 1 FROM guest_profiles WHERE nickname = $name AND guest_key <> $key";
  const check = db.prepare(taken);
  // Availability isn't a reservation. Repeat the check in the same write
  // statement so a lost race leaves the previous nickname intact.
  const save = db.prepare(`
    INSERT INTO guest_profiles(guest_key, nickname)
    SELECT $key, $name WHERE NOT EXISTS (${taken})
    ON CONFLICT(guest_key) DO UPDATE SET nickname = excluded.nickname
  `);
  return {
    read: (key: string) => lookup.get(key)?.nickname as string | undefined,
    available: (key: string, name: string) => !check.get({ $key: key, $name: name }),
    save: (key: string, name: string) => save.run({ $key: key, $name: name }).changes === 1,
  };
}
