"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Bell,
  BellOff,
  Clock3,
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
  isTimerState,
  remaining,
  updateTimer,
  type Durations,
  type Phase,
  type TimerState,
} from "../lib/pomodoro";
import { Pixel } from "./art";
import { Modal } from "./receipts";
import { pad } from "./time";

const personalPhases: Record<Phase, string> = { focus: "집중", short: "짧은 휴식", long: "긴 휴식" };
const livePhases = { ...personalPhases, short: "휴식 시간" };
type SavedTimer = { session: string; state: TimerState; open: boolean };

function readSaved(key: string, session: string): SavedTimer {
  const fallback = { session, state: createTimer(), open: false };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (isTimerState(saved?.state)) {
      if (saved.session === session)
        return { session, state: advance(saved.state, Date.now()), open: saved.open === true };
      return { ...fallback, state: createTimer(saved.state.durations) };
    }
  } catch {
    /* Storage may be unavailable in a private browser. */
  }
  return fallback;
}

function writeSaved(key: string, value: SavedTimer) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* In-memory controls still work. */
  }
}

function TimerSettings({
  personal,
  state,
  close,
  save,
}: {
  personal: boolean;
  state: TimerState;
  close: () => void;
  save: (durations: Durations) => void;
}) {
  const phases = personal ? personalPhases : livePhases;
  const [fields, setFields] = useState(state.durations);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save(fields);
    close();
  }
  return (
    <Modal label="뽀모도로 설정" close={close} kind="pom-settings">
      <h2>
        {personal ? <Pixel name="tomato" /> : <Timer />}
        뽀모도로 설정
      </h2>
      <p>집중과 휴식이 자동으로 이어져요. 집중을 4번 마치면 긴 휴식을 시작해요.</p>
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
        <button className="pom-default" type="button" onClick={() => setFields(DEFAULT_DURATIONS)}>
          기본값으로 복원
        </button>
        <p>각 시간은 1~120분으로 설정할 수 있어요. 적용하면 타이머가 첫 집중 구간으로 돌아가요.</p>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={close}>
            취소
          </button>
          <button type="submit" className="primary">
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

export function Pomodoro({
  view,
  children,
  onChromaKey,
}: {
  view: "personal" | "banner" | "source" | "preview";
  children?: ReactNode;
  onChromaKey?: () => void;
}) {
  const personal = view === "personal";
  const banner = view === "banner";
  const preview = view === "preview";
  const session = personal ? "personal" : "streamer";
  const key = "wild-studyroom:pomodoro:" + session;
  const startButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (banner || preview) return;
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
  }, [banner, preview]);
  const [saved, setSaved] = useState<SavedTimer>();
  const [now, setNow] = useState(0);
  const [settings, setSettings] = useState(false);
  const [bell, setBell] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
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
      void audio.current?.close();
      audio.current = null;
    };
  }, [key, session]);

  const state = saved?.state;
  useEffect(() => {
    if (!state || state.deadline === null) return;
    const tick = () => {
      const at = Date.now();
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
  }, [state]);
  if (!state || !saved) return children;

  function change(value: SavedTimer) {
    setSaved(value);
    setNow(Date.now());
    writeSaved(key, value);
  }
  const action = (command: Parameters<typeof updateTimer>[1]) => {
    change({ ...saved, state: updateTimer(state, command, Date.now()) });
  };
  async function toggleSound() {
    if (bell) {
      void audio.current?.close();
      audio.current = null;
      setBell(false);
    } else {
      try {
        const ctx = new AudioContext();
        audio.current = ctx;
        await ctx.resume();
        ring(ctx);
        setBell(true);
      } catch {
        setBell(false);
      }
    }
  }
  const left = remaining(state, now);
  const time = formatTimer(left);
  const next = state.phase !== "focus" ? "focus" : state.completed % 4 === 3 ? "long" : "short";
  const running = state.deadline !== null;
  const paused = !running && state.remainingMs < state.durations[state.phase] * 60000;
  const phase = (personal ? personalPhases : livePhases)[state.phase];
  const round = state.phase === "long" ? 4 : state.completed % 4;
  const started =
    running ||
    state.remainingMs < state.durations[state.phase] * 60000 ||
    state.completed > 0 ||
    state.phase !== "focus";
  return (
    <>
      {banner && (
        <button
          className="pom-switch"
          aria-expanded={saved.open}
          aria-label={saved.open ? "시계 보기" : "뽀모도로 타이머"}
          onClick={() => change({ ...saved, open: !saved.open })}
        >
          {saved.open ? (
            <>
              <Clock3 size={17} />
              시계 보기
            </>
          ) : (
            <>
              <Timer size={17} />
              {started ? phase + " " + time : "뽀모도로"}
            </>
          )}
        </button>
      )}
      {!banner || saved.open ? (
        <div className={"pomodoro " + state.phase}>
          <div className="pom-face">
            {(personal || banner) && (
              <div className="pom-top">
                <span className="pom-phase" role="status">
                  {personal && <Pixel name="tomato" />}
                  {phase}
                  {paused ? " · 일시정지" : ""}
                </span>
                {personal ? (
                  <span className="pom-length">{state.durations[state.phase]}분</span>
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
                <div style={{ transform: `scaleX(${left / (state.durations[state.phase] * 60000)})` }} />
              </div>
            )}
            {!preview && (
              <div className="pom-buttons">
                <button
                  ref={startButton}
                  className="pom-start"
                  onClick={() => action(running ? "pause" : "start")}
                >
                  {running ? <Pause /> : <Play />}
                  {running
                    ? "일시정지"
                    : state.remainingMs === state.durations[state.phase] * 60000
                      ? "시작"
                      : "이어하기"}
                </button>
                <button
                  aria-label="현재 구간 초기화"
                  title="현재 구간 초기화"
                  onClick={() => action("reset")}
                >
                  <RotateCcw />
                </button>
                <button aria-label="다음 구간" title="다음 구간" onClick={() => action("skip")}>
                  <SkipForward />
                </button>
                {typeof AudioContext !== "undefined" && (
                  <button
                    aria-label="구간 전환 알림음"
                    title={bell ? "알림음 끄기" : "알림음 켜기"}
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
                <button aria-label="뽀모도로 설정" title="뽀모도로 설정" onClick={() => setSettings(true)}>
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
      ) : (
        children
      )}
      {settings && (
        <TimerSettings
          personal={personal}
          state={state}
          close={() => setSettings(false)}
          save={(durations) => change({ ...saved, state: createTimer(durations) })}
        />
      )}
    </>
  );
}
