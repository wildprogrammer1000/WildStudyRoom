"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Headphones, LoaderCircle, Pause, Play } from "lucide-react";
import { usePathname } from "next/navigation";
import { Modal } from "./receipts";
import { prepareLoop, sounds, type Sound } from "./rain-loop";

const volumeKey = "wild-studyroom:rain-volume";
const Player = createContext<{ open: () => void; playing?: string } | null>(null);

export function WhiteNoiseButton() {
  const player = useContext(Player)!;
  const label = player.playing ? `백색소음 · ${player.playing} 재생 중` : "백색소음";
  return (
    <button
      className={player.playing ? "nav-item noise-button sounding" : "nav-item noise-button"}
      onClick={player.open}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
    >
      {player.playing ? <AudioLines aria-hidden="true" /> : <Headphones aria-hidden="true" />}
      백색소음
    </button>
  );
}

// Keep a single looping player alive across the lobby and personal timer.
export function WhiteNoiseProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (path !== "/" && path !== "/pomodoro") return children;
  return <RainPlayer>{children}</RainPlayer>;
}

function RainPlayer({ children }: { children: ReactNode }) {
  const output = useRef<{ context: AudioContext; level: GainNode } | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Sound>();
  const [status, setStatus] = useState<"paused" | "loading" | "playing" | "error">("paused");
  const [volume, setVolume] = useState(60);
  const playingName = status === "playing" ? selected?.name : undefined;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(volumeKey);
      if (saved && Number(saved) >= 0 && Number(saved) <= 100) setVolume(Number(saved));
    } catch {
      // Storage is optional.
    }
    return () => {
      pending.current?.abort();
      source.current?.stop();
      void output.current?.context.close();
    };
  }, []);

  function adjust(value: number) {
    setVolume(value);
    if (output.current) output.current.level.gain.value = value / 100;
    try {
      localStorage.setItem(volumeKey, String(value));
    } catch {
      // The volume still applies for this tab.
    }
  }

  async function toggle(sound: Sound) {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      if (!output.current) {
        const context = new AudioContext();
        const gain = context.createGain();
        gain.gain.value = volume / 100;
        gain.connect(context.destination);
        output.current = { context, level: gain };
      }
      const { context, level } = output.current;
      if (selected === sound && status !== "error") {
        if (status === "playing" || status === "loading") {
          setStatus("paused");
          await context.suspend();
          return;
        }
        if (source.current) {
          await context.resume();
          if (!request.signal.aborted) setStatus("playing");
          return;
        }
      }

      source.current?.stop();
      source.current = null;
      setSelected(sound);
      setStatus("loading");
      // Resume in the click handler before awaiting network or decoding work.
      const [response] = await Promise.all([
        fetch(`/sounds/rain-${sound.id}.mp3`, { signal: request.signal }),
        context.resume(),
      ]);
      if (!response.ok) throw new Error("Rain unavailable");
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      if (request.signal.aborted) return;
      const node = context.createBufferSource();
      const { loopStart, loopEnd } = prepareLoop(buffer, sound);
      node.buffer = buffer;
      node.loop = true;
      node.loopStart = loopStart;
      node.loopEnd = loopEnd;
      node.connect(level);
      node.start();
      source.current = node;
      setStatus("playing");
    } catch {
      if (!request.signal.aborted) setStatus("error");
    }
  }

  return (
    <Player.Provider value={{ open: () => setOpen(true), playing: playingName }}>
      {children}
      {open && (
        <Modal label="백색소음" kind="noise-dialog" close={() => setOpen(false)}>
          <h2>
            <Headphones aria-hidden="true" />
            백색소음
          </h2>
          <div className="rain-list" role="group" aria-label="빗소리 선택">
            {sounds.map((sound) => {
              const current = selected === sound;
              const loading = current && status === "loading";
              const playing = current && status === "playing";
              const Icon = loading ? LoaderCircle : playing ? Pause : Play;
              return (
                <button
                  key={sound.id}
                  className={current ? "rain-track selected" : "rain-track"}
                  aria-label={sound.name + (loading ? " 불러오기 취소" : playing ? " 일시정지" : " 재생")}
                  onClick={() => toggle(sound)}
                >
                  <span>
                    <strong>{sound.name}</strong>
                    {loading && <small>불러오는 중…</small>}
                  </span>
                  <span className="rain-toggle">
                    <Icon size={16} fill={loading ? "none" : "currentColor"} aria-hidden="true" />
                  </span>
                </button>
              );
            })}
          </div>
          {status === "error" && <p role="alert">재생할 수 없어요. 빗소리를 다시 선택해 주세요.</p>}
          <label className="rain-volume">
            음량
            <input
              type="range"
              aria-label="백색소음 음량"
              aria-valuetext={volume + "%"}
              value={volume}
              onChange={(event) => adjust(event.target.valueAsNumber)}
            />
            <span>{volume}%</span>
          </label>
        </Modal>
      )}
    </Player.Provider>
  );
}
