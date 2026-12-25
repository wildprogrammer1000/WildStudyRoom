import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStore } from "../server/store.ts";

const first = { key: "guest-a", number: "1000" };
// The same cosmetic guest number does not imply access to the same records.
const second = { key: "guest-b", number: first.number };
const start = Date.UTC(2026, 11, 25, 14, 48);
const minute = 60_000;
const enter = (seat, minutes = 30) => ({ kind: "enter", seat, minutes });
const leave = (id) => ({ kind: "leave", id });

function database(t) {
  const store = openStore(":memory:");
  t.after(store.close);
  return store;
}

test("seat and guest locks prevent double entry; no other guest's receipt is returned", (t) => {
  const { room, history } = database(t);
  const { active } = room(first, start, enter(7));
  assert.equal(active.seat, 7);
  assert.ok(room(second, start, enter(7)).error);
  assert.ok(room(first, start, enter(8)).error);
  assert.deepEqual(room(second, start), {
    guest: second.number,
    now: start,
    occupied: [7],
    seats: [{ seat: 7, endsAt: active.endsAt, visit: room(first, start).seats[0].visit }],
    cheers: [],
    active: null,
  });
  assert.deepEqual(history(second, start, 0), { now: start, count: 0, totalMs: 0, items: [] });
  assert.ok(room(second, start, leave(active.id)).error);
  assert.deepEqual(room(first, start).active, active);
});

test("elapsed time stops at early departure; old receipts cannot end new sessions", (t) => {
  const { room, history } = database(t);
  const { active } = room(first, start, enter(24, 240));
  const exitAt = start + 5 * minute + 1234;
  assert.equal(history(first, exitAt, 0).totalMs, exitAt - start);
  assert.deepEqual(room(first, exitAt, leave(active.id)).occupied, []);
  const next = room(first, exitAt, enter(24));
  assert.ok(room(first, exitAt + minute, leave(active.id)).error);
  const recent = history(first, exitAt + minute, 0);
  assert.equal(recent.items[0].id, next.active.id);
  assert.equal(recent.count, 2);
  assert.equal(recent.totalMs, exitAt - start + minute);
  const earlier = history(first, exitAt + minute, 1);
  assert.equal(earlier.items[0].leftAt, exitAt);
  assert.equal(earlier.items[0].id, active.id);
});

test("natural expiry frees both locks exactly at deadline without a scheduled job", (t) => {
  const { room, history, nextExpiry } = database(t);
  const { active } = room(first, start, enter(1));
  assert.equal(active.endsAt, start + 30 * minute);
  assert.equal(nextExpiry(start), active.endsAt);
  assert.ok(room(second, active.endsAt - 1, enter(1)).error);
  assert.deepEqual(room(first, active.endsAt).occupied, []);
  assert.equal(nextExpiry(active.endsAt), null);
  assert.equal(room(second, active.endsAt, enter(1)).active.seat, 1);
  assert.equal(room(first, active.endsAt, enter(2)).active.seat, 2);
  const all = history(first, active.endsAt + 180 * minute, 0);
  assert.equal(all.totalMs, 60 * minute);
  assert.deepEqual({ ...all.items[1] }, active);
});

test("schema rejects invalid seat or duration without persisting a receipt", (t) => {
  const { room, history } = database(t);
  for (const invalid of [enter(0), enter(25), enter(1, 5)]) {
    assert.throws(() => room(first, start, invalid), /CHECK constraint/);
  }
  assert.equal(history(first, start, 0).count, 0);
});

test("history and active seat survive restart, pagination keeps full totals", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "studyroom-db-"));
  const path = join(directory, "room.sqlite");
  t.after(() => rmSync(directory, { recursive: true }));
  const initial = openStore(path);
  for (let i = 0; i <= 20; ++i) initial.room(first, start + i * 30 * minute, enter(i + 1));
  initial.close();
  const restored = openStore(path);
  t.after(restored.close);
  const now = start + 601 * minute;
  assert.equal(restored.room(first, now).active.seat, 21);
  const page = restored.history(first, now, 0);
  assert.equal(page.items.length, 20);
  assert.equal(page.items[0].seat, 21);
  assert.equal(page.count, 21);
  assert.equal(page.totalMs, 601 * minute);
  assert.deepEqual(
    restored.history(first, now, 20).items.map((row) => row.seat),
    [1],
  );
});

test("cheers target the current visit, enforce cooldowns and expire with the recipient", (t) => {
  const { room, cheers, verify } = database(t);
  const third = { key: "guest-c", number: "1001" };
  const a = room(first, start, enter(1));
  const b = room(second, start, enter(2));
  const c = room(third, start, enter(3));
  const toSecond = b.seats[1].visit;
  const toThird = c.seats[2].visit;
  assert.equal(cheers.send(first.key, 2, toSecond, "응원1", start).recipient, second.key);
  assert.equal(cheers.send(first.key, 3, toThird, "응원2", start + 4999).status, 429);
  assert.equal(cheers.send(first.key, 3, toThird, "응원2", start + 5000).recipient, third.key);
  assert.equal(cheers.send(first.key, 2, toSecond, "응원3", start + minute - 1).status, 429);
  assert.equal(cheers.send(first.key, 2, toSecond, "응원3", start + minute).recipient, second.key);
  const inbox = room(second, start + minute).cheers;
  assert.deepEqual(
    inbox.map((item) => [item.message, item.fromSeat]),
    [
      ["응원3", 1],
      ["응원1", 1],
    ],
  );
  assert.deepEqual({ ...verify(a.active.id) }, a.active);
  assert.deepEqual(room(first, start + minute).cheers, []);
  assert.deepEqual(room(second, b.active.endsAt).cheers, []);
  assert.equal(cheers.send(first.key, 2, toSecond, "응원4", b.active.endsAt).status, 409);
  room(second, b.active.endsAt, enter(2));
  assert.deepEqual(cheers.inbox(b.active.id), []);
  assert.deepEqual(room(second, b.active.endsAt).cheers, []);
});

test("status writes are rate-limited per visit and their contents are purged on checkout or expiry", (t) => {
  const store = database(t);
  const { active } = store.room(first, start, enter(3));
  const status = (id, message) => ({ kind: "status", id, message });
  const rows = store.db.prepare("SELECT message FROM study_statuses");
  for (let i = 0; i < 10; i++) {
    const result = store.room(first, start + i, status(active.id, "집중 " + i));
    assert.equal(result.seats[0].status, "집중 " + i);
  }
  assert.equal(store.room(first, start + 9999, status(active.id, "차단")).status, 429);
  assert.equal(rows.get().message, "집중 9");
  assert.equal(store.room(first, start + 10000, status(active.id, "휴식")).seats[0].status, "휴식");
  store.room(first, start + 10001, leave(active.id));
  assert.equal(rows.get(), undefined);
  const next = store.room(second, start + 10002, enter(3));
  assert.equal("status" in next.seats[0], false);
  store.room(second, start + 10003, status(next.active.id, "독서"));
  assert.equal(rows.get().message, "독서");
  store.purgeVisitData(next.active.endsAt);
  assert.equal(rows.get(), undefined);
});

test("build history persists, skips restarts and records rollbacks in activation order", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "studyroom-version-"));
  const path = join(directory, "room.sqlite");
  t.after(() => rmSync(directory, { recursive: true }));
  const initial = openStore(path);
  initial.activateBuild("a");
  initial.close();
  const store = openStore(path);
  t.after(store.close);
  assert.equal(store.currentBuild(), "a");
  store.activateBuild("a");
  store.activateBuild("b");
  assert.equal(store.currentBuild(), "b");
  store.activateBuild("a");
  assert.equal(store.currentBuild(), "a");
  const rows = store.db.prepare("SELECT build_id FROM app_versions ORDER BY id").all();
  assert.deepEqual(rows.map((row) => row.build_id), ["a", "b", "a"]);
});
