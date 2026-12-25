import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { openStore } from "../server/store.ts";

const first = { key: "guest-a", number: "1000" };
// The same cosmetic guest number does not imply access to the same records.
const second = { key: "guest-b", number: first.number };
const start = Date.UTC(2026, 11, 25, 14, 48);
const minute = 60_000;
const enter = (seat, minutes = 30) => ({ kind: "enter", seat, minutes });
const leave = (id) => ({ kind: "leave", id });

const extend = ({ id, endsAt }, minutes) => ({ kind: "extend", id, expectedEndsAt: endsAt, minutes });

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
    todayUsers: 1,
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

test("VIP receipts keep their edition through extensions, checkout, expiry and seat reuse", (t) => {
  const { room, history, verify } = database(t);
  for (const seat of [1, 2, 3, 4]) {
    const now = start + seat * 60 * minute;
    const edition = seat <= 3 ? "gold" : null;
    const { active } = room(first, now, enter(seat));
    assert.equal(active.edition, edition);
    assert.ok(room(second, now, enter(seat)).error);
    assert.equal(room(first, now, extend(active, 30)).active.edition, edition);
    assert.equal(room(first, now + minute, leave(active.id)).checkedOut.edition, edition);
    const next = room(second, now + minute, enter(seat)).active;
    assert.equal(verify(next.id, next.endsAt).edition, edition);
    assert.equal(verify(active.id, next.endsAt).edition, edition);
    assert.equal(history(first, next.endsAt, 0).items[0].edition, edition);
  }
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
  assert.deepEqual(
    rows.map((row) => row.build_id),
    ["a", "b", "a"],
  );
});

test("extending a visit keeps status, cheers, QR and one elapsed-time record", (t) => {
  const { room, history, nextExpiry, verify, cheers } = database(t);
  const { active, seats } = room(first, start, enter(3));
  room(first, start, { kind: "status", id: active.id, message: "기출 풀이" });
  cheers.send(second.key, 3, seats[0].visit, "화이팅!", start);
  const now = active.endsAt - 1;
  const result = room(first, now, extend(active, 60));
  const endsAt = active.endsAt + 60 * minute;
  assert.deepEqual(result.active, {
    ...active,
    minutes: 90,
    endsAt,
    extendedMinutes: 60,
    extensionCount: 1,
  });
  assert.deepEqual(result.seats, [{ ...seats[0], endsAt, status: "기출 풀이" }]);
  assert.equal(result.cheers[0].message, "화이팅!");
  assert.deepEqual({ ...verify(active.id) }, result.active);
  assert.equal(nextExpiry(now), endsAt);
  assert.ok(room(second, active.endsAt, enter(3)).error);
  const exit = start + 43 * minute;
  const { checkedOut } = room(first, exit, leave(active.id));
  assert.equal(checkedOut.extendedMinutes, 60);
  assert.ok(room(first, exit, extend(result.active, 30)).error);
  const records = history(first, endsAt, 0);
  assert.equal(records.count, 1);
  assert.equal(records.totalMs, 43 * minute);
  assert.equal(records.items[0].leftAt, exit);
});

test("a visit can extend repeatedly up to, but not beyond, twelve hours from entry", (t) => {
  const { room, history } = database(t);
  let { active } = room(first, start, enter(19, 240));
  for (const minutes of [120, 120, 120, 60, 30]) {
    active = room(first, start, extend(active, minutes)).active;
  }
  assert.match(room(first, start, extend(active, 60)).error, /12시간/);
  const last = room(first, start, extend(active, 30)).active;
  assert.equal(last.endsAt, start + 720 * minute);
  assert.equal(last.extensionCount, 6);
  assert.equal(last.extendedMinutes, 480);
  assert.ok(room(first, start, extend(last, 30)).error);
  assert.equal(history(first, last.endsAt + minute, 0).totalMs, 720 * minute);
  const next = room(first, last.endsAt, enter(19)).active;
  assert.equal(next.extensionCount, 0);
  assert.ok(room(first, last.endsAt, extend(last, 30)).error);
  assert.deepEqual(room(first, last.endsAt).active, next);
});

test("legacy receipts migrate with status references, seat locks and history intact", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "studyroom-legacy-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, "room.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec(`
    CREATE TABLE receipts (
      id TEXT PRIMARY KEY, guest_key TEXT NOT NULL, seat INTEGER,
      minutes INTEGER CHECK(minutes IN (30,60,90,120,180,240)),
      started_at INTEGER, ends_at INTEGER, closed_at INTEGER
    ) STRICT;
    CREATE TABLE study_statuses (
      receipt_id TEXT PRIMARY KEY REFERENCES receipts(id), message TEXT NOT NULL,
      window_start INTEGER NOT NULL, writes INTEGER NOT NULL
    ) STRICT;
    INSERT INTO receipts VALUES ('archived','guest-a',1,30,0,1800000,900000),
                                ('current','guest-a',2,240,${start},${start + 240 * minute},NULL);
    INSERT INTO study_statuses VALUES ('current','열공',${start},1);
  `);
  legacy.close();
  const store = openStore(path);
  const { active } = store.room(first, start);
  assert.equal(active.extensionCount, 0);
  assert.ok(store.room(second, start, enter(2)).error);
  const extended = store.room(first, start, extend(active, 120)).active;
  assert.equal(extended.minutes, 360);
  store.close();
  const reopened = openStore(path);
  t.after(reopened.close);
  assert.deepEqual(reopened.room(first, start).active, extended);
  assert.equal(reopened.seats(start)[0].status, "열공");
  assert.equal(reopened.verify("archived").leftAt, 900000);
  assert.equal(reopened.verify("archived").edition, null);
  assert.equal(reopened.history(first, start, 0).totalMs, 900000);
  assert.equal(reopened.db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
  assert.deepEqual(reopened.db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("daily attendance counts guest owners, not visits or display numbers, across Korean midnight", (t) => {
  const { room, todayUsers } = database(t);
  const midnight = Date.UTC(2026, 11, 31, 15);
  const before = midnight - 30 * minute;
  assert.equal(todayUsers(before), 0);
  const { active } = room(first, before, enter(1));
  const again = room(second, before, enter(2, 60));
  assert.equal(again.todayUsers, 2);
  room({ key: "ends-at-midnight", number: "9876" }, before, enter(4));
  assert.equal(room(first, before + minute, leave(active.id)).todayUsers, 3);
  const returned = room(first, before + 2 * minute, enter(3));
  assert.equal(returned.todayUsers, 3);
  assert.equal(room(first, midnight - 1, leave(returned.active.id)).todayUsers, 3);
  assert.equal(todayUsers(midnight - 1), 3);
  assert.equal(todayUsers(midnight), 1);
  const extended = room(second, midnight, extend(again.active, 30));
  assert.equal(extended.todayUsers, 1);
  assert.equal(extended.seats.length, 1);
  assert.equal(room(first, midnight, enter(5)).todayUsers, 2);
  const later = room(first, midnight + 61 * minute);
  assert.equal(later.todayUsers, 2);
  assert.equal(later.seats.length, 0);
  assert.equal(todayUsers(midnight + 24 * 60 * minute), 0);
});

test("broadcast timers survive restarts, import once, and advance past unattended boundaries", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "study-timers-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, "room.sqlite");
  const auth = "Bearer " + "d".repeat(64);
  const db = openStore(path);
  const initial = {
    phase: "focus",
    completed: 0,
    durations: { focus: 40, short: 7 },
    remainingMs: 23000,
    deadline: 42,
  };
  const { source, state } = db.timers.control(auth, { action: "open", initial }, start).snapshot;
  assert.equal(state.deadline, start + 23000);
  db.close();
  const { timers, close } = openStore(path);
  t.after(close);
  const after = timers.control(auth, { action: "open", initial }, start + 24000).snapshot;
  assert.equal(after.source, source);
  assert.equal(after.state.phase, "short");
  assert.equal(after.state.deadline, start + 23000 + 7 * minute);
  assert.equal(timers.read(source, start + 23000 + 7 * minute).state.phase, "focus");
  const configured = timers.control(
    auth,
    { action: "configure", source, revision: 0, durations: { focus: 12, short: 3 }, firstFocusSeconds: 2 },
    start + minute,
  ).snapshot;
  assert.equal(configured.state.remainingMs, 2000);
  timers.control(auth, { action: "start", source, revision: 1 }, start + minute);
  const next = timers.read(source, start + minute + 2000);
  assert.equal(next.state.phase, "short");
  assert.equal(next.state.remainingMs, 3 * minute);
  assert.equal(next.state.completed, 1);
});

const mode = (receipt, mode) => ({
  kind: "mode",
  id: receipt.id,
  expectedRevision: receipt.modeRevision,
  mode,
});

test("breaks survive restart and extension; checkout freezes net study across midnight", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "studyroom-break-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, "room.sqlite");
  const db = openStore(path);
  const { active, seats } = db.room(first, start, enter(4));
  assert.equal(active.restMs, 0);
  assert.equal(active.restStartedAt, null);
  const pause = mode(active, "rest");
  assert.ok(db.room(second, start + minute, pause).error);
  const at = start + 10 * minute + 420;
  const resting = db.room(first, at, pause);
  assert.deepEqual(resting.seats, seats);
  assert.equal(resting.active.restStartedAt, at);
  assert.ok(db.room(first, at + 100, pause).error);
  db.close();
  const store = openStore(path);
  t.after(store.close);
  const extended = store.room(first, start + 15 * minute, extend(resting.active, 30)).active;
  assert.equal(extended.restStartedAt, at);
  assert.equal(store.history(first, start + 16 * minute, 0).totalMs, at - start);
  const resumed = store.room(first, at + 7 * minute, mode(extended, "study")).active;
  assert.equal(resumed.restMs, 7 * minute);
  assert.equal(resumed.restStartedAt, null);
  assert.ok(store.room(first, at + 8 * minute, pause).error);
  store.room(first, start + 32 * minute, mode(resumed, "rest"));
  const { checkedOut } = store.room(first, start + 40 * minute, leave(active.id));
  assert.equal(checkedOut.restMs, 15 * minute);
  assert.equal(checkedOut.restStartedAt, null);
  assert.deepEqual(store.verify(active.id, start + 60 * minute), checkedOut);
  assert.equal(store.history(first, start + 60 * minute, 0).totalMs, 25 * minute);
  assert.ok(store.room(first, start + 41 * minute, mode(checkedOut, "study")).error);
  const next = store.room(first, start + 42 * minute, enter(4)).active;
  assert.equal(next.restMs, 0);
  assert.equal(store.history(first, start + 45 * minute, 0).totalMs, 28 * minute);
});

test("an open break ends at natural expiry even if nobody loaded the app", (t) => {
  const store = database(t);
  const { active } = store.room(first, start, enter(1));
  const resting = store.room(first, start + minute, mode(active, "rest")).active;
  assert.ok(store.room(first, active.endsAt, mode(resting, "study")).error);
  const expired = store.history(first, active.endsAt + minute, 0);
  assert.equal(expired.totalMs, minute);
  assert.equal(expired.items[0].restMs, 29 * minute);
  assert.equal(expired.items[0].restStartedAt, null);
  store.room(second, active.endsAt + minute, enter(1));
  assert.deepEqual(store.verify(active.id, active.endsAt + 2 * minute), expired.items[0]);
});
