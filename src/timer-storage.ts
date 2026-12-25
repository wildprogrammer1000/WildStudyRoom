import { advance, createTimer, isTimerState, type TimerState } from "../lib/pomodoro";

export type SavedTimer = { session: string; state: TimerState; open: boolean };

export function readSaved(key: string, session: string): SavedTimer {
  const fallback = { session, state: createTimer(), open: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    // Older tabs may have saved a third phase. Keep the user's settings and
    // completion count, but cap that break at the regular duration.
    const state = saved?.state;
    if (state?.durations && "long" in state.durations) {
      const { focus, short } = state.durations;
      state.durations = { focus, short };
      if (state.phase === "long") {
        state.phase = "short";
        const budget = Math.min(state.remainingMs, short * 60_000);
        if (state.deadline !== null) state.deadline -= state.remainingMs - budget;
        state.remainingMs = budget;
      }
    }
    if (isTimerState(state)) {
      if (saved.session === session)
        return { session, state: advance(state, Date.now()), open: saved.open === true };
      return { ...fallback, state: createTimer(state.durations) };
    }
  } catch {
    /* Storage may be unavailable in a private browser. */
  }
  return fallback;
}

export function writeSaved(key: string, value: SavedTimer) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* In-memory controls still work. */
  }
}
