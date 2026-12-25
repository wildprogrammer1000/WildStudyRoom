import { test } from "node:test";
import assert from "node:assert/strict";
import { advance, createTimer, isTimerState, remaining, updateTimer } from "../lib/pomodoro.ts";

const minute = 60_000;
const start = Date.parse("2026-12-25T14:30:00Z");

test("a paused timer survives a round trip and resumes without counting paused time", () => {
  const fresh = createTimer();
  assert.equal(fresh.phase, "focus");
  assert.equal(fresh.deadline, null);
  assert.equal(remaining(fresh, start), 25 * minute);
  const running = updateTimer(fresh, "start", start);
  assert.equal(advance(running, start + 50), running);
  assert.equal(updateTimer(running, "start", start + 300), running);
  const paused = updateTimer(running, "pause", start + 1_234);
  const restored = JSON.parse(JSON.stringify(paused));
  assert.ok(isTimerState(restored));
  assert.equal(advance(restored, start + 50 * minute), restored);
  assert.equal(remaining(restored, start + 50 * minute), 25 * minute - 1_234);
  const resumed = updateTimer(restored, "start", start + 50 * minute);
  assert.equal(resumed.deadline, start + 75 * minute - 1_234);
});

test("boundaries include a long break only after each fourth completed focus", () => {
  const timer = updateTimer(createTimer(), "start", start);
  for (const [at, phase, completed, next] of [
    [25, "short", 1, 30],
    [30, "focus", 1, 55],
    [85, "short", 3, 90],
    [115, "long", 4, 130],
    [130, "focus", 4, 155],
    [245, "long", 8, 260],
  ]) {
    const current = advance(timer, start + at * minute);
    assert.deepEqual(
      [current.phase, current.completed, current.deadline],
      [phase, completed, start + next * minute],
    );
    assert.equal(advance(current, start + at * minute), current);
  }
  const latePause = updateTimer(timer, "pause", start + 115 * minute + 876);
  assert.equal(latePause.phase, "long");
  assert.equal(latePause.remainingMs, 15 * minute - 876);
  const reset = updateTimer(latePause, "reset", start + 116 * minute);
  assert.equal(reset.remainingMs, 15 * minute);
  assert.equal(reset.completed, 4);
  assert.equal(reset.deadline, null);
});

test("skip preserves running status and does not award a completion or long break", () => {
  const fresh = createTimer();
  const pausedBreak = updateTimer(fresh, "skip", start);
  assert.equal(pausedBreak.phase, "short");
  assert.equal(pausedBreak.deadline, null);
  assert.deepEqual(updateTimer(pausedBreak, "skip", start), fresh);
  const timer = updateTimer(fresh, "start", start);
  const skipped = updateTimer(timer, "skip", start + 95 * minute);
  assert.equal(skipped.phase, "short");
  assert.equal(skipped.completed, 3);
  assert.equal(skipped.deadline, start + 100 * minute);
  const next = advance(skipped, start + 125 * minute);
  assert.equal(next.phase, "long");
  assert.equal(next.completed, 4);
  assert.equal(updateTimer(next, "reset", next.deadline - 1).deadline, null);
});

test("long sleep jumps whole custom cycles without drift, even from a resumed break", () => {
  const timer = updateTimer(createTimer({ focus: 2, short: 1, long: 4 }), "start", start);
  const paused = updateTimer(timer, "pause", start + 2 * minute + 300);
  const resumed = updateTimer(paused, "start", start + 500 * minute);
  const cycles = 1_000_000;
  const now = resumed.deadline + cycles * 15 * minute + 987;
  const restored = advance(JSON.parse(JSON.stringify(resumed)), now);
  assert.equal(restored.completed, 1 + cycles * 4);
  assert.equal(restored.phase, "focus");
  assert.equal(remaining(restored, now), 2 * minute - 987);
});

test("invalid settings and corrupted snapshots are rejected", () => {
  const fresh = createTimer({ focus: 120, short: 1, long: 1 });
  assert.ok(isTimerState(fresh));
  for (const invalid of [0, -1, 121, 1.5, NaN, Infinity, "60", null]) {
    const durations = { ...fresh.durations, short: invalid };
    assert.equal(isTimerState({ ...fresh, durations }), false);
    assert.throws(() => createTimer(durations), RangeError);
  }
  for (const invalid of [
    null,
    {},
    [],
    { ...fresh, phase: "pause" },
    { ...fresh, completed: -1 },
    { ...fresh, remainingMs: 0 },
    { ...fresh, remainingMs: 120 * minute + 1 },
    { ...fresh, deadline: "123" },
    { ...fresh, deadline: NaN },
    { ...fresh, durations: {} },
  ]) {
    assert.equal(isTimerState(invalid), false);
  }
});
