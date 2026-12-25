import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../server/store.ts";
import { periodBounds } from "../lib/rankings.ts";

const monday = Date.parse("2026-06-01T00:00:00+09:00");
const minute = 60000;
function makeGuest(number, suffix = 0) {
  const key = number.toString(16).padStart(8, "0") + suffix.toString(16).padStart(56, "0");
  return { key, number: String(number).padStart(4, "0") };
}
const guest = makeGuest(12);
const enter = { kind: "enter", seat: 1, minutes: 60 };
function database(t) {
  const store = openStore(":memory:");
  t.after(store.close);
  return store;
}

test("KST boundaries include Sunday, leap days and year rollover", () => {
  const sunday = monday - 1;
  const day = 24 * 60 * minute;
  assert.deepEqual(periodBounds("daily", sunday), { start: monday - day, end: monday });
  assert.deepEqual(periodBounds("weekly", sunday), { start: monday - 7 * day, end: monday });
  assert.deepEqual(periodBounds("monthly", sunday), { start: monday - 31 * day, end: monday });
  for (const period of ["daily", "weekly", "monthly"]) {
    assert.equal(periodBounds(period, monday).start, monday);
  }
  const feb = Date.parse("2028-02-01T00:00:00+09:00");
  assert.deepEqual(periodBounds("monthly", feb), { start: feb, end: feb + 29 * day });
  const jan = Date.parse("2027-01-01T00:00:00+09:00");
  assert.equal(periodBounds("monthly", jan - 1).end, jan);
});

test("study splits at KST boundaries, including completed and open rests on either side", (t) => {
  const { room, rankings } = database(t);
  const time = (n) => monday + n * minute;
  const { id } = room(guest, time(-30), enter).active;
  const mode = (n, mode, expectedRevision) => {
    assert.ok(room(guest, time(n), { kind: "mode", id, mode, expectedRevision }).active);
  };
  mode(-25, "rest", 0);
  mode(-15, "study", 1);
  mode(-5, "rest", 2);
  assert.equal(rankings.read(guest, "weekly", time(-1)).me.seconds, 15 * 60);
  assert.deepEqual(rankings.read(guest, "daily", time(2)).entries, []);
  mode(5, "study", 3);
  mode(12, "rest", 4);
  assert.equal(rankings.read(guest, "daily", time(15)).me.seconds, 7 * 60);
  mode(17, "study", 5);
  for (const period of ["daily", "weekly", "monthly"]) {
    assert.equal(rankings.read(guest, period, time(20)).me.seconds, 10 * 60);
  }
  room(guest, time(21), { kind: "leave", id });
  const next = room(guest, time(25), enter).active;
  assert.equal(rankings.read(guest, "weekly", time(40)).me.seconds, 26 * 60);
  room(guest, time(45), { kind: "mode", id: next.id, mode: "rest", expectedRevision: 0 });
  assert.equal(rankings.read(guest, "weekly", time(100)).me.seconds, 31 * 60);
});

test("within a week and month, only today's score truncates the overnight session", (t) => {
  const { room, rankings } = database(t);
  const tuesday = monday + 24 * 60 * minute;
  room(guest, tuesday - 40 * minute, enter);
  const now = tuesday + 3 * 60 * minute;
  assert.equal(rankings.read(guest, "daily", now).me.seconds, 20 * 60);
  assert.equal(rankings.read(guest, "weekly", now).me.seconds, 60 * 60);
  assert.equal(rankings.read(guest, "monthly", now).me.seconds, 60 * 60);
});

test("tied guests with identical labels stay distinct and untracked receipts are excluded", (t) => {
  const { room, rankings, db } = database(t);
  const now = monday + 10 * minute;
  const peers = [0, 1, 2, 3].map(i => makeGuest(12, i));
  peers.forEach((person, i) => {
    room(person, monday + [2, 2, 5, 3][i] * minute, { ...enter, seat: i + 1 });
  });
  const outsider = rankings.read(makeGuest(9072), "weekly", now);
  assert.deepEqual(outsider.me, { seconds: 0, rank: null, gap: null });
  assert.deepEqual(outsider.entries.map(e => e.rank), [1, 1, 3, 4]);
  assert.ok(outsider.entries.every(e => !e.mine));
  const mine = rankings.read(peers[2], "weekly", now);
  assert.deepEqual(mine.me, { seconds: 300, rank: 4, gap: 120 });
  assert.deepEqual(mine.entries.filter(e => e.mine), [{ rank: 4, seconds: 300, guest: "0012", mine: true }]);
  assert.equal(rankings.read(guest, "weekly", now).me.gap, null);
  db.prepare("UPDATE receipts SET rest_ms = NULL WHERE guest_key = ?").run(peers[3].key);
  assert.deepEqual(rankings.read(peers[2], "weekly", now).me, { seconds: 300, rank: 3, gap: 180 });
});

test("nickname follows the owner, not the four-digit label, and never appears on seats", (t) => {
  const { profiles, rankings, room, seats } = database(t);
  const other = makeGuest(12, 1);
  room(guest, monday, enter);
  room(other, monday, { ...enter, seat: 2 });
  profiles.save(guest.key, "새벽공부");
  const now = monday + minute;
  const { entries } = rankings.read(other, "daily", now);
  assert.equal(entries.find(e => !e.mine).nickname, "새벽공부");
  assert.equal(entries.find(e => e.mine).nickname, undefined);
  assert.ok(!JSON.stringify(seats(now)).includes("새벽공부"));
});

test("rank and gap persist beyond each period's visible limit", (t) => {
  const { rankings, room } = database(t);
  for (let i = 0; i <= 30; i++) {
    const person = i === 30 ? guest : makeGuest(1000 + i);
    const { id } = room(person, monday, enter).active;
    room(person, monday + (60 - i) * 1000, { kind: "leave", id });
  }
  for (const [period, limit] of [["daily", 10], ["weekly", 20], ["monthly", 30]]) {
    const { count, entries, me } = rankings.read(guest, period, monday + 2 * minute);
    assert.equal(count, 31);
    assert.equal(entries.length, limit);
    assert.equal(entries.at(-1).rank, limit);
    assert.deepEqual(me, { seconds: 30, rank: 31, gap: 1 });
  }
});

test("upgrade preserves old receipts and uses a lower bound for unknown overnight break times", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "study-rank-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "db.sqlite");
  const old = openStore(path);
  const { id } = old.room(guest, monday - 30 * minute, enter).active;
  old.room(guest, monday - 20 * minute, { kind: "mode", id, mode: "rest", expectedRevision: 0 });
  old.room(guest, monday - 10 * minute, { kind: "mode", id, mode: "study", expectedRevision: 1 });
  old.room(guest, monday + 20 * minute, { kind: "leave", id });
  old.db.exec("ALTER TABLE receipts DROP COLUMN rest_after_midnight_ms");
  old.close();
  const upgraded = openStore(path);
  upgraded.close();
  const store = openStore(path);
  t.after(store.close);
  const { me } = store.rankings.read(guest, "daily", monday + 60 * minute);
  assert.equal(me.seconds, 600);
  assert.equal(me.rank, 1);
  assert.equal(store.history(guest, monday + 60 * minute, 0).totalMs, 40 * minute);
});

test("all study is ranked even when a legacy opt-out exists before restart and re-entry", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "study-rank-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "db.sqlite");
  const observer = makeGuest(7295);
  const original = openStore(path);
  const { id } = original.room(guest, monday, enter).active;
  assert.equal(original.rankings.read(observer, "daily", monday + 999).count, 0);
  assert.deepEqual(original.rankings.read(observer, "daily", monday + 1000).entries,
    [{ rank: 1, guest: "0012", seconds: 1, mine: false }]);
  original.db.exec("CREATE TABLE ranking_opt_outs (guest_key TEXT PRIMARY KEY) STRICT");
  original.db.prepare("INSERT INTO ranking_opt_outs VALUES (?)").run(guest.key);
  original.room(guest, monday + minute, { kind: "leave", id });
  original.close();

  const store = openStore(path);
  t.after(store.close);
  store.room(guest, monday + 2 * minute, enter);
  const now = monday + 3 * minute;
  for (const period of ["daily", "weekly", "monthly"]) {
    assert.deepEqual(store.rankings.read(observer, period, now).entries,
      [{ rank: 1, guest: "0012", seconds: 120, mine: false }]);
    assert.deepEqual(store.rankings.read(guest, period, now).me, { rank: 1, seconds: 120, gap: null });
  }
});
