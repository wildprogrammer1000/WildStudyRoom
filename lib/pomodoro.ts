export type Phase = "focus" | "short";
export type Durations = Record<Phase, number>;
export const DEFAULT_DURATIONS: Durations = { focus: 25, short: 5 };

export type TimerState = {
  phase: Phase;
  completed: number;
  durations: Durations;
  /** Present only until the first focus ends or is skipped. */
  firstFocusSeconds?: number;
  /** Time left when paused, or the budget at the last start/transition. */
  remainingMs: number;
  /** Absolute timestamp, so background tabs do not need to tick. */
  deadline: number | null;
};

const minute = 60_000;

export function validFirstFocus(seconds: number) {
  return Number.isInteger(seconds) && seconds >= 1 && seconds <= 120 * 60;
}

export function phaseDurationMs(state: TimerState) {
  return state.firstFocusSeconds === undefined
    ? state.durations[state.phase] * minute
    : state.firstFocusSeconds * 1000;
}

// A fresh phase has a full budget. Resuming a paused phase is silent.
export function isFreshStart(state: TimerState) {
  return state.deadline === null && state.remainingMs === phaseDurationMs(state);
}

function validDurations(value: unknown): value is Durations {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { focus, short } = value as Partial<Durations>;
  return [focus, short].every(
    (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 120,
  );
}

export function isTimerState(value: unknown): value is TimerState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as TimerState;
  const { phase, completed, durations, firstFocusSeconds, remainingMs, deadline } = state;
  return (
    (phase === "focus" || phase === "short") &&
    validDurations(durations) &&
    Number.isSafeInteger(completed) &&
    completed >= 0 &&
    (firstFocusSeconds === undefined ||
      (phase === "focus" && completed === 0 && validFirstFocus(firstFocusSeconds))) &&
    Number.isSafeInteger(remainingMs) &&
    remainingMs > 0 &&
    remainingMs <= phaseDurationMs(state) &&
    (deadline === null || (Number.isSafeInteger(deadline) && deadline > 0))
  );
}

export function createTimer(durations: Durations = DEFAULT_DURATIONS, firstFocusSeconds?: number): TimerState {
  if (!validDurations(durations)) throw new RangeError("각 시간은 1~120분 사이의 정수여야 해요.");
  if (firstFocusSeconds !== undefined && !validFirstFocus(firstFocusSeconds))
    throw new RangeError("첫 집중 시간은 1초부터 120분까지 설정할 수 있어요.");
  return {
    phase: "focus",
    completed: 0,
    durations: { ...durations },
    firstFocusSeconds,
    remainingMs: (firstFocusSeconds ?? durations.focus * 60) * 1000,
    deadline: null,
  };
}

export function remaining(state: TimerState, nowMs: number): number {
  if (state.deadline === null) return state.remainingMs;
  return Math.max(0, Math.min(state.remainingMs, state.deadline - nowMs));
}

export function advance(state: TimerState, nowMs: number): TimerState {
  if (state.deadline === null || nowMs < state.deadline) return state;

  // Each full cycle contains one focus and one break, from either boundary.
  const { durations } = state;
  const cycleMs = (durations.focus + durations.short) * minute;
  const cycles = Math.floor((nowMs - state.deadline) / cycleMs);
  let completed = state.completed + cycles;
  let deadline = state.deadline + cycles * cycleMs;
  let phase = state.phase;
  do {
    if (phase === "focus") completed++;
    phase = phase === "focus" ? "short" : "focus";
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
      return { ...current, deadline: null, remainingMs: phaseDurationMs(current) };
    case "skip": {
      const phase = current.phase === "focus" ? "short" : "focus";
      const remainingMs = current.durations[phase] * minute;
      return {
        ...current,
        firstFocusSeconds: undefined,
        phase,
        remainingMs,
        deadline: running ? nowMs + remainingMs : null,
      };
    }
  }
}

export type TimerSnapshot = {
  source: string;
  revision: number;
  /** Only on the accepted command and its live broadcast, never on a read. */
  started?: true;
  skipped?: true;
  now: number;
  state: TimerState;
};

export type TimerCommand =
  | { action: Parameters<typeof updateTimer>[1] }
  | { action: "configure"; durations: Durations; firstFocusSeconds?: number };

export const sourcePattern = /^[a-f0-9]{48}$/;
