"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Headphones, LoaderCircle, Pause, Play } from "lucide-react";
import { usePathname } from "next/navigation";
import { Modal } from "./receipts";

const sounds = [
  { id: "yard", name: "빗소리 1" },
  { id: "awning", name: "빗소리 2" },
  { id: "forest", name: "빗소리 3" },
] as const;

type Sound = (typeof sounds)[number];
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
  const audio = useRef<HTMLAudioElement>(null);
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
  }, []);

  function adjust(value: number) {
    setVolume(value);
    audio.current!.volume = value / 100;
    try {
      localStorage.setItem(volumeKey, String(value));
    } catch {
      // The volume still applies for this tab.
    }
  }

  function toggle(sound: Sound) {
    const player = audio.current!;
    if (selected === sound && !player.paused) {
      player.pause();
      setStatus("paused");
      return;
    }
    if (selected !== sound || player.error) player.src = `/sounds/rain-${sound.id}.mp3`;
    setSelected(sound);
    setStatus("loading");
    player.volume = volume / 100;
    void player.play().catch((error) => {
      // Switching tracks or pausing can interrupt an earlier play request.
      if (error.name !== "AbortError") setStatus("error");
    });
  }

  return (
    <Player.Provider value={{ open: () => setOpen(true), playing: playingName }}>
      {children}
      <audio
        ref={audio}
        loop
        preload="none"
        onPlaying={() => setStatus("playing")}
        onPause={(event) => {
          if (event.currentTarget.paused && !event.currentTarget.error) setStatus("paused");
        }}
        onError={() => setStatus("error")}
      />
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
