"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AudioLines, Headphones, LoaderCircle, Pause, Play } from "lucide-react";
import { usePathname } from "next/navigation";
import { Modal } from "./receipts";
import { sounds } from "./rain-loop";
import { createRainPlayer, type PlayerState } from "./rain-player";

const Player = createContext<{ open: () => void; playing?: string; waiting?: string } | null>(null);

export function WhiteNoiseButton() {
  const player = useContext(Player)!;
  const label = player.playing
    ? `백색소음 · ${player.playing} 재생 중`
    : player.waiting
      ? `백색소음 · ${player.waiting} 재생 대기 중 · 화면을 누르면 이어집니다`
      : "백색소음";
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
  const player = useRef<ReturnType<typeof createRainPlayer> | null>(null);
  const [open, setOpen] = useState(false);
  const [{ selected, status, volume }, setPlayer] = useState<PlayerState>({ status: "paused", volume: 60 });
  const playing = status === "playing" ? selected?.name : undefined;
  const waiting = status === "waiting" ? selected?.name : undefined;

  useEffect(() => {
    const instance = createRainPlayer(setPlayer);
    player.current = instance;
    return () => {
      instance.destroy();
      player.current = null;
    };
  }, []);

  return (
    <Player.Provider value={{ open: () => setOpen(true), playing, waiting }}>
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
              const waiting = current && status === "waiting";
              const playing = current && (status === "playing" || waiting);
              const Icon = loading ? LoaderCircle : playing ? Pause : Play;
              return (
                <button
                  key={sound.id}
                  className={current ? "rain-track selected" : "rain-track"}
                  aria-label={sound.name + (loading ? " 불러오기 취소" : playing ? " 일시정지" : " 재생")}
                  onClick={() => player.current?.toggle(sound)}
                >
                  <span>
                    <strong>{sound.name}</strong>
                    {waiting && <small>재생 대기 중…</small>}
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
              onChange={(event) => player.current?.adjust(event.target.valueAsNumber)}
            />
            <span>{volume}%</span>
          </label>
        </Modal>
      )}
    </Player.Provider>
  );
}
