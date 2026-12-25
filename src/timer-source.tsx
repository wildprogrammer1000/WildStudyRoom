"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Palette } from "lucide-react";
import { sourcePattern } from "../lib/pomodoro";
import { TIMER_SOURCE } from "../lib/streamer";
import { useBroadcastTimer } from "./use-broadcast-timer";
import { BroadcastFrame } from "./fullscreen";
import { Pomodoro } from "./pomodoro";
import { Modal } from "./receipts";

const preferenceKey = "wild-studyroom:pomodoro:chroma";
const presets = [
  { name: "투명", color: "" },
  { name: "초록", color: "#00ff00" },
  { name: "파랑", color: "#0000ff" },
];

function parseColor(value: string | null) {
  return value && /^[0-9a-f]{6}$/i.test(value) ? "#" + value.toLowerCase() : "";
}

export function timerSourceUrl(color: string, source?: string) {
  const params = new URLSearchParams();
  if (color) params.set("bg", color.slice(1));
  if (source) params.set("source", source);
  return TIMER_SOURCE + (params.size ? "?" + params : "");
}

function savePreference(color: string) {
  try {
    localStorage.setItem(preferenceKey, color.slice(1));
  } catch {
    // The popup and OBS URL work without browser storage.
  }
}

// Remember the launcher's choice, but never override a running OBS source's URL.
export function useChromaPreference() {
  const [color, setColor] = useState("");
  useEffect(() => {
    try {
      setColor(parseColor(localStorage.getItem(preferenceKey)));
    } catch {
      // Default to transparent if storage is unavailable.
    }
    function onStorage(event: StorageEvent) {
      if (event.key === preferenceKey) setColor(parseColor(event.newValue));
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  function select(next: string) {
    setColor(next);
    savePreference(next);
  }
  return [color, select] as const;
}

export function ChromaPicker({ color, select }: { color: string; select: (color: string) => void }) {
  const [code, setCode] = useState<string | null>(null);
  const custom = !presets.some((preset) => preset.color === color);
  return (
    <div className="chroma-picker" role="group" aria-label="크로마키 색상">
      <div className="source-caption">
        크로마키 색상
        <input
          type="text"
          className="chroma-code"
          aria-label="크로마키 색상 코드"
          title="6자리 HEX 색상 코드 (예: #00FF00)"
          placeholder="투명"
          maxLength={7}
          value={code ?? color.toUpperCase()}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            const value = event.target.value;
            setCode(value);
            const next = parseColor(value.replace(/^#/, ""));
            if (next) select(next);
          }}
          onBlur={() => setCode(null)}
        />
      </div>
      <div className="chroma-options">
        {presets.map((preset) => (
          <button
            key={preset.name}
            type="button"
            aria-pressed={color === preset.color}
            onClick={() => select(preset.color)}
          >
            <i style={{ backgroundColor: preset.color }} />
            {preset.name}
          </button>
        ))}
        <label className={custom ? "custom-selected" : ""}>
          <i style={{ backgroundColor: custom ? color : undefined }} />
          직접 선택
          <input
            type="color"
            aria-label="크로마키 색상 직접 선택"
            value={color || "#ffffff"}
            onChange={(event) => select(event.target.value)}
          />
        </label>
      </div>
    </div>
  );
}

export default function TimerSource() {
  const params = useSearchParams();
  const color = parseColor(params.get("bg"));
  const source = params.get("source");
  return source !== null ? (
    <ObsTimer key={source} source={source} color={color} />
  ) : (
    <TimerPopup color={color} />
  );
}

function ObsTimer({ source, color }: { source: string; color: string }) {
  const live = useBroadcastTimer("obs", source);
  return (
    <main className="broadcast-frame pom-source" style={{ backgroundColor: color }}>
      {!sourcePattern.test(source) || live.error ? (
        <div className="pom-digits" role="status" aria-label="송출 주소를 확인해 주세요.">
          --:--
        </div>
      ) : (
        <Pomodoro view="preview" live={live} />
      )}
    </main>
  );
}

function TimerPopup({ color }: { color: string }) {
  const live = useBroadcastTimer("popup");
  const [draft, setDraft] = useState<string | null>(null);
  const close = () => setDraft(null);
  return (
    <BroadcastFrame className="pom-source" backgroundColor={color}>
      <Pomodoro view="source" live={live} onChromaKey={() => setDraft(color)} />
      {draft !== null && (
        <Modal label="크로마키 설정" kind="chroma-dialog" close={close}>
          <h2>
            <Palette />
            크로마키 설정
          </h2>
          <ChromaPicker color={draft} select={setDraft} />
          <div className="dialog-actions">
            <button className="secondary" onClick={close}>
              취소
            </button>
            <button
              className="primary"
              onClick={() => {
                window.history.replaceState(null, "", timerSourceUrl(draft));
                savePreference(draft);
                close();
              }}
            >
              적용하기
            </button>
          </div>
        </Modal>
      )}
    </BroadcastFrame>
  );
}
