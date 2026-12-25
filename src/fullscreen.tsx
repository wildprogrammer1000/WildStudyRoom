"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Maximize, Minimize } from "lucide-react";
import { STREAMER } from "../lib/streamer";

function toggleFullscreen() {
  if (!document.fullscreenEnabled) return;
  const request = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  void request.catch(() => {
    /* The browser may disallow fullscreen in embedded sources. */
  });
}

export function FullscreenButton() {
  const [full, setFull] = useState<boolean | null>(null);
  useEffect(() => {
    if (!document.fullscreenEnabled) return;
    const update = () => setFull(Boolean(document.fullscreenElement));
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  if (full === null) return null;
  const label = full ? "전체 화면 종료" : "전체 화면";
  return (
    <button className="expand" title={label} aria-label={label} onClick={toggleFullscreen}>
      {full ? <Minimize /> : <Maximize />}
    </button>
  );
}

// Keep the actual browser source clean until the operator interacts with it.
export function BroadcastFrame({
  className,
  children,
  backgroundColor,
}: {
  className: string;
  children: ReactNode;
  backgroundColor?: string;
}) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    let timeout: number;
    function reveal() {
      setActive(true);
      clearTimeout(timeout);
      timeout = window.setTimeout(() => setActive(false), 2200);
    }
    function hotkey(event: KeyboardEvent) {
      if (
        document.querySelector("dialog[open]") ||
        event.repeat ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      )
        return;
      if (event.key.toLowerCase() === "f") toggleFullscreen();
      if (event.key === "Escape" && !document.fullscreenElement) {
        if (window.opener) window.close();
        else
          location.replace(
            new URLSearchParams(location.search).get("status") === "off"
              ? STREAMER + "?status=off"
              : STREAMER,
          );
      }
    }
    window.addEventListener("keydown", hotkey);
    window.addEventListener("pointermove", reveal);
    window.addEventListener("pointerdown", reveal);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("keydown", hotkey);
      window.removeEventListener("pointermove", reveal);
      window.removeEventListener("pointerdown", reveal);
    };
  }, []);
  return (
    <main
      style={{ backgroundColor }}
      className={"broadcast-frame " + className + (active ? " show-tools" : "")}
      onDoubleClick={(event) => {
        if (!(event.target as Element).closest("button, dialog")) toggleFullscreen();
      }}
    >
      {children}
      <FullscreenButton />
    </main>
  );
}
