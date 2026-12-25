import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomState } from "../lib/room";

export async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000), ...options });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(
      body?.error || (response.status === 429 ? "잠시 후 다시 시도해 주세요." : "서버에 연결할 수 없어요."),
    );
  }
  return response.json();
}

export function useRoom() {
  const [room, setRoom] = useState<RoomState>();
  const [now, setNow] = useState(Date.now);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const offset = useRef(0);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const writing = useRef(false);

  const sync = useCallback((state: RoomState) => {
    offset.current = state.now - Date.now();
    setRoom(state);
    setNow(state.now);
    setOffline(false);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current || writing.current) {
      pending.current = true;
      return;
    }
    inFlight.current = true;
    do {
      pending.current = false;
      try {
        const state = await request<RoomState>("/api/room");
        if (!writing.current && !pending.current) sync(state);
      } catch {
        if (!writing.current) setOffline(true);
      }
    } while (pending.current && !writing.current);
    inFlight.current = false;
  }, [sync]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now() + offset.current), 500);
    const events = new EventSource("/api/events");
    events.onmessage = refresh;
    void refresh();
    let lastCheck = Date.now();
    const poll = window.setInterval(() => {
      if (events.readyState !== EventSource.OPEN || Date.now() - lastCheck >= 30000) {
        lastCheck = Date.now();
        void refresh();
      }
    }, 4000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(tick);
      clearInterval(poll);
      events.close();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [refresh]);

  const expires = room?.active?.endsAt;
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(refresh, Math.max(100, expires - Date.now() - offset.current + 100));
    return () => clearTimeout(timer);
  }, [expires, refresh]);

  async function change(method: "POST" | "DELETE", data: object) {
    writing.current = true;
    setBusy(true);
    try {
      const state = await request<RoomState>("/api/room", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      sync(state);
      return state;
    } finally {
      writing.current = false;
      setBusy(false);
      void refresh();
    }
  }
  return { room, now, busy, offline, refresh, change };
}
