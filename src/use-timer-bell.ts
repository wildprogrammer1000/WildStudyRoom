import { useEffect, useRef, useState } from "react";
import { advance, type TimerState } from "../lib/pomodoro";
import type { BroadcastTimer } from "./use-broadcast-timer";

function ring(context: AudioContext, start = context.currentTime) {
  const voice = context.createOscillator();
  const volume = context.createGain();
  voice.frequency.value = 740;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.12, start + 0.012);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);
  voice.connect(volume).connect(context.destination);
  voice.start(start);
  voice.stop(start + 0.9);
  return { voice, start };
}

const popupBellKey = "wild-studyroom:pomodoro:popup:bell";

export type TimerView = "personal" | "panel" | "source" | "preview" | "obs";

export function useTimerBell(
  view: TimerView,
  state: TimerState | undefined,
  remote: BroadcastTimer["snapshot"],
) {
  const popup = view === "source";
  const obs = view === "obs";
  const scheduled = useRef(new Map<number, ReturnType<typeof ring>>());
  const lastPlayed = useRef<number | undefined>(undefined);
  const lastCommandBell = useRef<number | undefined>(undefined);
  const audio = useRef<AudioContext | null>(null);
  const pendingBellUntil = useRef(0);
  const [status, setStatus] = useState<"off" | "waiting" | "ready">("off");

  function enable(preview: boolean) {
    if (audio.current) return;
    try {
      const context = new AudioContext();
      audio.current = context;
      const update = () => {
        const ready = context.state === "running";
        setStatus(ready ? "ready" : "waiting");
        if (ready && pendingBellUntil.current) {
          if (Date.now() < pendingBellUntil.current) ring(context);
          pendingBellUntil.current = 0;
        }
      };
      context.onstatechange = update;
      update();
      // The confirmation tone belongs to the user's click, never to a page reload.
      if (preview) ring(context);
      void context.resume().catch(() => {});
    } catch {
      setStatus("off");
    }
  }

  function disable() {
    const context = audio.current;
    if (!context) return;
    scheduled.current.clear();
    pendingBellUntil.current = 0;
    audio.current = null;
    context.onstatechange = null;
    void context.close().catch(() => {});
  }

  useEffect(() => {
    try {
      if (obs || (popup && localStorage.getItem(popupBellKey) === "on")) enable(false);
    } catch {
      // A blocked storage API should not prevent manual alerts.
    }
    return disable;
  }, [popup, obs]);

  useEffect(() => {
    if (status !== "waiting") return;
    // Browsers may leave resume() pending until a trusted input after a reload.
    const unlock = () => void audio.current?.resume().catch(() => {});
    // Also retry after a temporary audio interruption or restoring a Space.
    window.addEventListener("focus", unlock);
    document.addEventListener("visibilitychange", unlock);
    window.addEventListener("pointerup", unlock, true);
    window.addEventListener("keydown", unlock, true);
    window.addEventListener("click", unlock, true);
    return () => {
      window.removeEventListener("focus", unlock);
      document.removeEventListener("visibilitychange", unlock);
      window.removeEventListener("pointerup", unlock, true);
      window.removeEventListener("keydown", unlock, true);
      window.removeEventListener("click", unlock, true);
    };
  }, [status]);

  function toggleSound() {
    if (audio.current) {
      disable();
      setStatus("off");
    } else {
      enable(true);
    }
    if (!popup) return;
    try {
      if (audio.current) localStorage.setItem(popupBellKey, "on");
      else localStorage.removeItem(popupBellKey);
    } catch {
      // The setting still applies until this window closes.
    }
  }

  function ringNow() {
    const context = audio.current;
    if (!context) return;
    // A restored popup's first click can start the timer before resume() finishes.
    // Don't replay an old command if audio stays blocked until a later visit.
    if (context.state === "running") ring(context);
    else pendingBellUntil.current = Date.now() + 750;
  }

  // A control window receives both the HTTP response and the socket event.
  // Initial loads, reconnects and settings changes must stay silent.
  useEffect(() => {
    if (!remote?.started && !remote?.skipped) return;
    if (lastCommandBell.current === remote.revision) return;
    lastCommandBell.current = remote.revision;
    ringNow();
  }, [remote]);

  useEffect(() => {
    const context = audio.current;
    if (!context) return;
    const now = Date.now() + (remote?.offset ?? 0);
    const audioNow = context.currentTime;
    const queue = scheduled.current;
    // Use the server's state and offset together, even before the display
    // has applied a pause, skip or corrected clock.
    const timer = remote?.state ?? state;
    const current = timer && advance(timer, now);
    const deadlines: number[] = [];
    if (context.state === "running" && current?.deadline != null) {
      // Let the audio thread cover both boundaries even when the window is
      // on another desktop and JS timers are throttled for a whole minute.
      const next = current.phase === "focus" ? "short" : "focus";
      deadlines.push(current.deadline, current.deadline + current.durations[next] * 60_000);
    }

    // Reconcile instead of replaying on each poll. Never cut off a sounding
    // bell. A jump in wall time can cross a boundary before the audio clock.
    let missed = false;
    for (const [deadline, tone] of queue) {
      const wanted = deadlines.includes(deadline);
      const started = tone.start <= audioNow;
      const drift = tone.start - audioNow - (deadline - now) / 1000;
      if (wanted && (started || Math.abs(drift) < 0.1)) continue;
      if (started) {
        lastPlayed.current = deadline;
      } else {
        tone.voice.stop();
        if (deadline <= now && deadlines.length) {
          lastPlayed.current = deadline;
          missed = true;
        }
      }
      queue.delete(deadline);
    }
    if (missed) ring(context);
    for (const deadline of deadlines) {
      // A slightly older clock estimate can put us just before the bell again.
      if (deadline !== lastPlayed.current && !queue.has(deadline)) {
        queue.set(deadline, ring(context, audioNow + (deadline - now) / 1000));
      }
    }
  }, [state, remote, status]);

  return { bell: status !== "off", waiting: status === "waiting", toggleSound, ringNow };
}
