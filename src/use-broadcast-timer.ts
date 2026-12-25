import { useCallback, useEffect, useRef, useState } from "react";
import { remaining, sourcePattern, type TimerCommand, type TimerSnapshot } from "../lib/pomodoro";
import { readSaved } from "./timer-storage";
import { request } from "./use-room";

const legacy = "wild-studyroom:pomodoro:streamer";
const ownerKey = legacy + ":control";
const panelKey = legacy + ":expanded";

// The control secret never appears in a URL, WebSocket or OBS response.
function controllerKey() {
  let key = localStorage.getItem(ownerKey);
  if (!key || !/^[a-f0-9]{64}$/.test(key)) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    localStorage.setItem(ownerKey, key);
  }
  return key;
}

function post(key: string, body: object) {
  return request<TimerSnapshot>("/api/timer", {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
    body: JSON.stringify(body),
  });
}

export function useBroadcastTimer(mode: "panel" | "popup" | "off" | "obs", source?: string) {
  const [active, setActive] = useState(mode === "popup");
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<TimerSnapshot & { offset: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owner = useRef("");
  const pending = useRef(false);
  const activate = () => setActive(true);

  function toggle() {
    activate();
    setOpen(!open);
    try {
      localStorage.setItem(panelKey, String(!open));
    } catch {
      /* Display preference only. */
    }
  }

  const receive = useCallback((next: TimerSnapshot) => {
    const offset = next.now - Date.now();
    setSnapshot((prev) => {
      if (
        prev &&
        prev.source === next.source &&
        (next.revision < prev.revision || (next.revision === prev.revision && next.now < prev.now))
      )
        return prev;
      return { ...next, offset };
    });
  }, []);

  // Passive seat-only views never provision a timer or request a guest cookie.
  useEffect(() => {
    if (mode !== "panel") return;
    function restore() {
      try {
        const previous = localStorage.getItem(legacy);
        if (previous || localStorage.getItem(ownerKey)) setActive(true);
        const expanded = localStorage.getItem(panelKey);
        setOpen(expanded === null ? !!previous && readSaved(legacy, "streamer").open : expanded === "true");
      } catch {
        /* Surface storage errors only when the timer is used. */
      }
    }
    restore();
    window.addEventListener("storage", restore);
    return () => window.removeEventListener("storage", restore);
  }, [mode]);

  useEffect(() => {
    if (!active || (mode !== "panel" && mode !== "popup")) return;
    let stopped = false;
    let retry: number;
    async function connectOwner() {
      try {
        const key = controllerKey();
        // A reload or a second control window should not consume a write request.
        const { snapshot } = await request<{ snapshot: TimerSnapshot | null }>("/api/timer", {
          credentials: "omit",
          headers: { Authorization: "Bearer " + key },
        });
        if (stopped) return;
        const previous = readSaved(legacy, "streamer");
        if (previous.open && localStorage.getItem(panelKey) === null)
          localStorage.setItem(panelKey, "true");
        const next =
          snapshot ??
          (await post(key, {
            action: "open",
            initial: { ...previous.state, remainingMs: remaining(previous.state, Date.now()) || 1 },
          }));
        if (stopped) return;
        owner.current = key;
        receive(next);
        setError("");
        localStorage.removeItem(legacy);
      } catch {
        if (stopped) return;
        setError("방송 타이머 연결 중이에요. 네트워크와 브라우저 저장 권한을 확인해 주세요.");
        retry = window.setTimeout(connectOwner, 5000);
      }
    }
    void connectOwner();
    return () => {
      stopped = true;
      clearTimeout(retry);
    };
  }, [active, mode, receive]);

  const channel = mode === "obs" ? source : snapshot?.source;
  const refresh = useCallback(async () => {
    if (!channel || !sourcePattern.test(channel)) return;
    const next = await request<TimerSnapshot>("/api/timer?source=" + channel, { credentials: "omit" });
    receive(next);
  }, [channel, receive]);

  useEffect(() => {
    if (!channel || !sourcePattern.test(channel) || mode === "off") return;
    let stopped = false;
    let socket: WebSocket;
    let retry: number;
    let attempts = 0;
    let lastCheck = Date.now();
    const sync = () => {
      void refresh().catch(() => {});
    };
    function connect() {
      const url = new URL("/api/ws", location.origin);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("timer", channel!);
      socket = new WebSocket(url);
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        const next: TimerSnapshot = JSON.parse(data);
        if (next.source !== channel) return;
        attempts = 0;
        lastCheck = Date.now();
        receive(next);
      };
      socket.onclose = (event) => {
        if (stopped) return;
        if (event.code === 1008 && mode === "obs") {
          setError("송출 주소를 확인해 주세요.");
          clearInterval(poll);
          return;
        }
        sync();
        retry = window.setTimeout(connect, Math.min(15000, 750 * 2 ** attempts++));
      };
    }
    connect();
    // Reconcile clock drift, OS sleep and missed messages even on a half-open socket.
    const poll = window.setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN || Date.now() - lastCheck >= 30000) {
        lastCheck = Date.now();
        sync();
      }
    }, 4000);
    window.addEventListener("online", sync);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(poll);
      socket.close();
      window.removeEventListener("online", sync);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [channel, mode, receive, refresh]);

  async function send(command: TimerCommand) {
    if (!owner.current || !snapshot || pending.current || mode === "obs") return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      receive(
        await post(owner.current, { ...command, source: snapshot.source, revision: snapshot.revision }),
      );
    } catch (e) {
      setError(
        e instanceof TypeError || e instanceof DOMException
          ? "연결을 확인한 뒤 다시 시도해 주세요."
          : (e as Error).message,
      );
      await refresh().catch(() => {});
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { snapshot, send, open, toggle, activate, busy, error };
}
export type BroadcastTimer = ReturnType<typeof useBroadcastTimer>;
