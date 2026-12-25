"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Bell,
  BellOff,
  ChevronDown,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  SkipForward,
  Timer,
} from "lucide-react";
import {
  advance,
  createTimer,
  DEFAULT_DURATIONS,
  phaseDurationMs,
  remaining,
  updateTimer,
  validFirstFocus,
  type Durations,
  type Phase,
  type TimerState,
} from "../lib/pomodoro";
import type { BroadcastTimer } from "./use-broadcast-timer";
import { readSaved, writeSaved, type SavedTimer } from "./timer-storage";
import { Pixel } from "./art";
import { Modal } from "./receipts";
import { pad } from "./time";

const personalPhases: Record<Phase, string> = { focus: "집중", short: "휴식" };
const livePhases = { ...personalPhases, short: "휴식 시간" };
function TimerSettings({
  personal,
  state,
  close,
  save,
}: {
  personal: boolean;
  state: TimerState;
  close: () => void;
  save: (durations: Durations, firstFocusSeconds?: number) => void;
}) {
  const phases = personal ? personalPhases : livePhases;
  const [fields, setFields] = useState(state.durations);
  const [customStart, setCustomStart] = useState(state.firstFocusSeconds !== undefined);
  const [minutes, setMinutes] = useState(Math.floor((state.firstFocusSeconds ?? 0) / 60));
  const [seconds, setSeconds] = useState((state.firstFocusSeconds ?? 0) % 60);
  const firstSeconds = minutes * 60 + seconds;
  const validStart =
    Number.isInteger(minutes) && seconds >= 0 && seconds < 60 && validFirstFocus(firstSeconds);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (customStart && !validStart) return;
    save(fields, customStart ? firstSeconds : undefined);
    close();
  }
  return (
    <Modal label="뽀모도로 설정" close={close} kind="pom-settings">
      <h2>
        {personal ? <Pixel name="tomato" /> : <Timer />}
        뽀모도로 설정
      </h2>
      <p>집중과 휴식을 반복해요. 다른 타이머에서 이어갈 때는 첫 집중 시간만 따로 정하세요.</p>
      <form onSubmit={submit}>
        {(Object.keys(phases) as Phase[]).map((phase) => (
          <label key={phase}>
            {phases[phase]}
            <span>
              <input
                type="number"
                aria-label={phases[phase] + (phases[phase].endsWith("시간") ? "(분)" : " 시간(분)")}
                min={1}
                max={120}
                required
                value={fields[phase] || ""}
                onChange={(e) => setFields({ ...fields, [phase]: Number(e.target.value) })}
              />
              분
            </span>
          </label>
        ))}
        <div className="pom-first">
          <label>
            <input
              type="checkbox"
              checked={customStart}
              onChange={(event) => setCustomStart(event.target.checked)}
            />
            첫 집중 시간 따로 설정
          </label>
          {customStart && (
            <>
              <div className="pom-first-time">
                <label>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="첫 집중 시간(분)"
                    min={0}
                    max={120}
                    value={minutes || ""}
                    placeholder="0"
                    onChange={(event) => setMinutes(Number(event.target.value))}
                  />
                  분
                </label>
                <label>
                  <input
                    type="number"
                    inputMode="numeric"
                    aria-label="첫 집중 시간(초)"
                    min={0}
                    max={59}
                    value={seconds || ""}
                    placeholder="0"
                    onChange={(event) => setSeconds(Number(event.target.value))}
                  />
                  초
                </label>
              </div>
              <output>
                {validStart
                  ? `${formatTimer(firstSeconds * 1000)} → 휴식 ${fields.short}분 → 집중 ${fields.focus}분`
                  : "다른 타이머에 남은 시간을 입력하세요. (1초~120분)"}
              </output>
            </>
          )}
        </div>
        <button className="pom-default" type="button" onClick={() => {
          setFields(DEFAULT_DURATIONS);
          setCustomStart(false);
          setMinutes(0);
          setSeconds(0);
        }}>
          기본값으로 복원
        </button>
        <p>반복 시간은 1~120분이에요. 적용하면 완료 횟수가 초기화돼요.</p>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary" disabled={customStart && !validStart}>
            적용하기
          </button>
        </div>
      </form>
    </Modal>
  );
}

function formatTimer(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return pad(Math.floor(seconds / 60)) + ":" + pad(seconds % 60);
}

// A single quiet notification, enabled by an explicit user gesture.
function ring(context: AudioContext) {
  const voice = context.createOscillator();
  const volume = context.createGain();
  const start = context.currentTime;
  voice.frequency.value = 740;
  volume.gain.setValueAtTime(0, start);
  volume.gain.linearRampToValueAtTime(0.12, start + 0.012);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);
  voice.connect(volume).connect(context.destination);
  voice.start(start);
  voice.stop(start + 0.9);
}

const popupBellKey = "wild-studyroom:pomodoro:popup:bell";

function useTimerBell(popup: boolean) {
  const audio = useRef<AudioContext | null>(null);
  const [status, setStatus] = useState<"off" | "waiting" | "ready">("off");

  function enable(preview: boolean) {
    if (audio.current) return;
    try {
      const context = new AudioContext();
      audio.current = context;
      const update = () => setStatus(context.state === "running" ? "ready" : "waiting");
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
    audio.current = null;
    context.onstatechange = null;
    void context.close().catch(() => {});
  }

  useEffect(() => {
    try {
      if (popup && localStorage.getItem(popupBellKey) === "on") enable(false);
    } catch {
      // A blocked storage API should not prevent manual alerts.
    }
    return disable;
  }, [popup]);

  useEffect(() => {
    if (status !== "waiting") return;
    // Browsers may leave resume() pending until a trusted input after a reload.
    const unlock = () => void audio.current?.resume().catch(() => {});
    window.addEventListener("pointerup", unlock, true);
    window.addEventListener("keydown", unlock, true);
    window.addEventListener("click", unlock, true);
    return () => {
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

  return { audio, bell: status !== "off", waiting: status === "waiting", toggleSound };
}

export function Pomodoro({
  view,
  live,
  onChromaKey,
}: {
  view: "personal" | "panel" | "source" | "preview";
  live?: BroadcastTimer;
  onChromaKey?: () => void;
}) {
  const personal = view === "personal";
  const panel = view === "panel";
  const preview = view === "preview";
  const session = "personal";
  const key = "wild-studyroom:pomodoro:personal";
  const remote = live?.snapshot;
  const startButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (panel || preview) return;
    function play(event: KeyboardEvent) {
      if (
        event.code !== "Space" ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector("dialog[open]") ||
        (event.target as Element).closest("button, input, a")
      )
        return;
      event.preventDefault();
      startButton.current?.click();
    }
    window.addEventListener("keydown", play);
    return () => window.removeEventListener("keydown", play);
  }, [panel, preview]);
  const [saved, setSaved] = useState<SavedTimer>();
  const [now, setNow] = useState(0);
  const [settings, setSettings] = useState(false);
  const { audio, bell, waiting, toggleSound } = useTimerBell(view === "source");
  useEffect(() => {
    if (!personal) return;
    const restore = () => {
      setSaved(readSaved(key, session));
      setNow(Date.now());
    };
    restore();
    function onStorage(event: StorageEvent) {
      if (event.key === key) restore();
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", restore);
    };
  }, [personal]);
  useEffect(() => {
    if (remote) {
      setSaved({ session: "streamer", state: remote.state, open: false });
      setNow(Date.now() + remote.offset);
    }
  }, [remote]);

  const state = saved?.state;
  useEffect(() => {
    if (!state || state.deadline === null) return;
    const tick = () => {
      const at = Date.now() + (remote?.offset ?? 0);
      setNow(at);
      const next = advance(state, at);
      if (next !== state) {
        if (audio.current?.state === "running") ring(audio.current);
        setSaved((prev) => (prev && prev.state === state ? { ...prev, state: next } : prev));
      }
    };
    const id = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [state, remote]);
  if (!state || !saved) {
    if (!panel) return live?.error && !preview ? <p role="alert">{live.error}</p> : null;
    return <>
      <button className="pom-switch" aria-label="뽀모도로 타이머" aria-expanded={live?.open}
        onClick={live?.toggle}><Timer size={17} />{live?.open ? "연결 중…" : "뽀모도로"}<ChevronDown size={17} /></button>
      {live?.error && <p role="alert">{live.error}</p>}
    </>;
  }

  function change(value: SavedTimer) {
    setSaved(value);
    setNow(Date.now());
    writeSaved(key, value);
  }
  const action = (command: Parameters<typeof updateTimer>[1]) => {
    if (live) void live.send({ action: command });
    else change({ ...saved, state: updateTimer(state, command, Date.now()) });
  };
  const left = remaining(state, now);
  const time = formatTimer(left);
  const next = state.phase === "focus" ? "short" : "focus";
  const running = state.deadline !== null;
  const durationMs = phaseDurationMs(state);
  const paused = !running && state.remainingMs < durationMs;
  const phase = (personal ? personalPhases : livePhases)[state.phase];
  const round = state.phase === "short" && state.completed > 0 ? ((state.completed - 1) % 4) + 1 : state.completed % 4;
  const started =
    running ||
    state.remainingMs < durationMs ||
    state.completed > 0 ||
    state.phase !== "focus";
  return (
    <>
      {panel && (
        <button
          className="pom-switch"
          aria-expanded={live?.open}
          aria-label={live?.open ? "뽀모도로 접기" : "뽀모도로 타이머"}
          onClick={live?.toggle}
        >
          <Timer size={17} />
          {!live?.open && started ? phase + " " + time : "뽀모도로"}
          <ChevronDown size={17} />
        </button>
      )}
      {(!panel || live?.open) && (
        <div className={"pomodoro " + state.phase}>
          <div className="pom-face">
            {(personal || panel) && (
              <div className="pom-top">
                <span className="pom-phase" role="status">
                  {personal && <Pixel name="tomato" />}
                  {phase}
                  {paused ? " · 일시정지" : ""}
                </span>
                {personal ? (
                  <span className="pom-length">
                    {state.firstFocusSeconds ? "첫 집중 " + formatTimer(durationMs) : state.durations[state.phase] + "분"}
                  </span>
                ) : (
                  <span className="pom-rounds" aria-label={`이번 세트 집중 ${round}회 완료`}>
                    {[1, 2, 3, 4].map((n) => (
                      <i key={n} className={n <= round ? "filled" : ""} />
                    ))}
                  </span>
                )}
              </div>
            )}
            <div
              role="timer"
              aria-label={phase + " 남은 시간 " + time}
              className={time.length > 5 ? "pom-digits wide" : "pom-digits"}
            >
              {[...time].map((digit, i) => (
                <span key={i} className={digit === ":" ? "colon" : ""}>
                  {digit}
                </span>
              ))}
            </div>
            {personal && (
              <div className="pom-track" aria-hidden="true">
                <div style={{ transform: `scaleX(${left / durationMs})` }} />
              </div>
            )}
            {!preview && (
              <div className="pom-buttons">
                <button
                  ref={startButton}
                  className="pom-start"
                  disabled={live?.busy}
                  onClick={() => action(running ? "pause" : "start")}
                >
                  {running ? <Pause /> : <Play />}
                  {running ? "일시정지" : paused ? "이어하기" : "시작"}
                </button>
                <button
                  disabled={live?.busy}
                  aria-label="현재 구간 초기화"
                  title="현재 구간 초기화"
                  onClick={() => action("reset")}
                >
                  <RotateCcw />
                </button>
                <button disabled={live?.busy} aria-label="다음 구간" title="다음 구간" onClick={() => action("skip")}>
                  <SkipForward />
                </button>
                {typeof AudioContext !== "undefined" && (
                  <button
                    aria-label="구간 전환 알림음"
                    title={waiting ? "화면을 누르면 알림음이 활성화돼요" : bell ? "알림음 끄기" : "알림음 켜기"}
                    aria-pressed={bell}
                    onClick={toggleSound}
                  >
                    {bell ? <Bell /> : <BellOff />}
                  </button>
                )}
                {onChromaKey && (
                  <button aria-label="크로마키 설정" title="크로마키 설정" onClick={onChromaKey}>
                    <Palette />
                  </button>
                )}
                <button disabled={live?.busy} aria-label="뽀모도로 설정" title="뽀모도로 설정" onClick={() => setSettings(true)}>
                  <Settings2 />
                </button>
              </div>
            )}
          </div>
          {personal && (
            <div className="pom-summary">
              <div>
                <span>
                  집중 완료 <b>{state.completed}회</b>
                </span>
                <span className="pom-tomatoes" aria-label={`이번 세트 집중 ${round}회 완료`}>
                  {[1, 2, 3, 4].map((n) => (
                    <span key={n} className={n <= round ? "filled" : ""}>
                      <Pixel name="tomato" />
                    </span>
                  ))}
                </span>
              </div>
              <div>
                다음 구간 <ArrowRight size={17} />
                <b>
                  {personalPhases[next]} {state.durations[next]}분
                </b>
              </div>
            </div>
          )}
        </div>
      )}
      {live?.error && !preview && <p className="timer-error" role="alert">{live.error}</p>}
      {settings && (
        <TimerSettings
          personal={personal}
          state={state}
          close={() => setSettings(false)}
          save={(durations, firstSeconds) => {
            if (live) void live.send({ action: "configure", durations, firstFocusSeconds: firstSeconds });
            else change({ ...saved, state: createTimer(durations, firstSeconds) });
          }}
        />
      )}
    </>
  );
}
