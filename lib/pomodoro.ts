export type Phase = "focus" | "short" | "long";
export type Durations = Record<Phase, number>;
export const DEFAULT_DURATIONS: Durations = { focus: 25, short: 5, long: 15 };

export type TimerState = {
  phase: Phase;
  completed: number;
  durations: Durations;
  /** Time left when paused, or the budget at the last start/transition. */
  remainingMs: number;
  /** Absolute timestamp, so background tabs do not need to tick. */
  deadline: number | null;
};

const minute = 60_000;

function validDurations(value: unknown): value is Durations {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { focus, short, long } = value as Partial<Durations>;
  return [focus, short, long].every(
    (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 120,
  );
}

export function isTimerState(value: unknown): value is TimerState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { phase, completed, durations, remainingMs, deadline } = value as TimerState;
  return (
    (phase === "focus" || phase === "short" || phase === "long") &&
    validDurations(durations) &&
    Number.isSafeInteger(completed) &&
    completed >= 0 &&
    Number.isSafeInteger(remainingMs) &&
    remainingMs > 0 &&
    remainingMs <= durations[phase] * minute &&
    (deadline === null || (Number.isSafeInteger(deadline) && deadline > 0))
  );
}

export function createTimer(durations: Durations = DEFAULT_DURATIONS): TimerState {
  if (!validDurations(durations)) throw new RangeError("각 시간은 1~120분 사이의 정수여야 해요.");
  return {
    phase: "focus",
    completed: 0,
    durations: { ...durations },
    remainingMs: durations.focus * minute,
    deadline: null,
  };
}

export function remaining(state: TimerState, nowMs: number): number {
  if (state.deadline === null) return state.remainingMs;
  return Math.max(0, Math.min(state.remainingMs, state.deadline - nowMs));
}

export function advance(state: TimerState, nowMs: number): TimerState {
  if (state.deadline === null || nowMs < state.deadline) return state;

  // From any phase boundary, eight transitions always include four focus
  // periods, three short breaks and one long break. Jump whole cycles first.
  const { durations } = state;
  const cycleMs = (4 * durations.focus + 3 * durations.short + durations.long) * minute;
  const cycles = Math.floor((nowMs - state.deadline) / cycleMs);
  let completed = state.completed + cycles * 4;
  let deadline = state.deadline + cycles * cycleMs;
  let phase = state.phase;
  do {
    if (phase === "focus") {
      completed++;
      phase = completed % 4 === 0 ? "long" : "short";
    } else {
      phase = "focus";
    }
    deadline += durations[phase] * minute;
  } while (deadline <= nowMs);
  return { phase, completed, durations, remainingMs: durations[phase] * minute, deadline };
}

export function updateTimer(
  state: TimerState,
  action: "start" | "pause" | "skip" | "reset",
  nowMs: number,
): TimerState {
  // Resolve any elapsed boundary before acting on the current phase.
  const current = advance(state, nowMs);
  const running = current.deadline !== null;
  switch (action) {
    case "start":
      return running ? current : { ...current, deadline: nowMs + current.remainingMs };
    case "pause":
      return running ? { ...current, deadline: null, remainingMs: remaining(current, nowMs) } : current;
    case "reset":
      return { ...current, deadline: null, remainingMs: current.durations[current.phase] * minute };
    case "skip": {
      const phase = current.phase === "focus" ? "short" : "focus";
      const remainingMs = current.durations[phase] * minute;
      return { ...current, phase, remainingMs, deadline: running ? nowMs + remainingMs : null };
    }
  }
}
