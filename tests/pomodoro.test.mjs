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

test("every completed focus gets the same break, including the fourth and eighth", () => {
  const timer = updateTimer(createTimer(), "start", start);
  for (const [at, phase, completed, next] of [
    [25, "short", 1, 30],
    [30, "focus", 1, 55],
    [85, "short", 3, 90],
    [115, "short", 4, 120],
    [120, "focus", 4, 145],
    [235, "short", 8, 240],
  ]) {
    const current = advance(timer, start + at * minute);
    assert.deepEqual(
      [current.phase, current.completed, current.deadline],
      [phase, completed, start + next * minute],
    );
    assert.equal(advance(current, start + at * minute), current);
  }
  const latePause = updateTimer(timer, "pause", start + 115 * minute + 876);
  assert.equal(latePause.phase, "short");
  assert.equal(latePause.remainingMs, 5 * minute - 876);
  const reset = updateTimer(latePause, "reset", start + 116 * minute);
  assert.equal(reset.remainingMs, 5 * minute);
  assert.equal(reset.completed, 4);
  assert.equal(reset.deadline, null);
});

test("skip preserves running status and does not award a completion", () => {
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
  assert.equal(next.phase, "short");
  assert.equal(next.completed, 4);
  assert.equal(updateTimer(next, "reset", next.deadline - 1).deadline, null);
});

test("long sleep jumps whole custom cycles without drift, even from a resumed break", () => {
  const timer = updateTimer(createTimer({ focus: 2, short: 1 }), "start", start);
  const paused = updateTimer(timer, "pause", start + 2 * minute + 300);
  const resumed = updateTimer(paused, "start", start + 500 * minute);
  const cycles = 1_000_000;
  const now = resumed.deadline + cycles * 3 * minute + 987;
  const restored = advance(JSON.parse(JSON.stringify(resumed)), now);
  assert.equal(restored.completed, 1 + cycles);
  assert.equal(restored.phase, "focus");
  assert.equal(remaining(restored, now), 2 * minute - 987);
});

test("invalid settings and corrupted snapshots are rejected", () => {
  const fresh = createTimer({ focus: 120, short: 1 });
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

test("a one-time first focus survives pause, reset and reload but never repeats", () => {
  const durations = { focus: 10, short: 3 };
  const initial = createTimer(durations, 750);
  const running = updateTimer(initial, "start", start);
  assert.equal(running.deadline, start + 750_000);
  const paused = JSON.parse(JSON.stringify(updateTimer(running, "pause", start + 1_500)));
  assert.ok(isTimerState(paused));
  assert.equal(paused.remainingMs, 748_500);
  assert.deepEqual(updateTimer(paused, "reset", start), initial);
  const resumed = updateTimer(paused, "start", start + 5_000);
  const rest = advance(resumed, resumed.deadline);
  assert.equal(rest.phase, "short");
  assert.equal(rest.completed, 1);
  assert.equal(rest.remainingMs, 3 * minute);
  assert.equal(rest.firstFocusSeconds, undefined);
  const repeat = advance(resumed, rest.deadline);
  assert.equal(repeat.phase, "focus");
  assert.equal(repeat.remainingMs, 10 * minute);
  assert.deepEqual(advance(resumed, rest.deadline + 13 * minute), {
    ...repeat, completed: 2, deadline: repeat.deadline + 13 * minute,
  });
  const skipped = updateTimer(updateTimer(initial, "skip", start), "skip", start);
  assert.deepEqual(skipped, createTimer(durations));
});

test("first focus can be a single second but cannot exceed 120 minutes", () => {
  for (const seconds of [1, 7200]) assert.ok(isTimerState(createTimer(undefined, seconds)));
  for (const seconds of [-1, 0, 0.5, 7201, NaN, Infinity]) {
    assert.throws(() => createTimer(undefined, seconds), RangeError);
    assert.equal(isTimerState({ ...createTimer(), firstFocusSeconds: seconds }), false);
  }
  const timer = createTimer(undefined, 1);
  assert.equal(isTimerState({ ...timer, phase: "short" }), false);
  assert.equal(isTimerState({ ...timer, remainingMs: 1001 }), false);
});
