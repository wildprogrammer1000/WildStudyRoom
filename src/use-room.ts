import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomEvent, RoomState, SeatInfo } from "../lib/room";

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

type Snapshot = { now: number; seats: SeatInfo[] };

export function useRoom(publicOnly: boolean) {
  const [room, setRoom] = useState<RoomState>();
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [now, setNow] = useState(Date.now);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const offset = useRef(0);
  const latest = useRef(0);
  const inFlight = useRef(false);
  const pending = useRef(false);
  const writing = useRef(false);

  const updateMap = useCallback((state: Snapshot) => {
    // A response that was already in flight must not undo a newer socket update.
    if (state.now < latest.current) return;
    latest.current = state.now;
    offset.current = state.now - Date.now();
    setSnapshot({ now: state.now, seats: state.seats });
    setNow(state.now);
    setOffline(false);
  }, []);

  const sync = useCallback(
    (state: RoomState) => {
      setRoom(state);
      updateMap(state);
    },
    [updateMap],
  );

  const refresh = useCallback(async () => {
    if (inFlight.current || writing.current) {
      pending.current = true;
      return;
    }
    inFlight.current = true;
    do {
      pending.current = false;
      try {
        if (publicOnly) updateMap(await request<Snapshot>("/api/seats"));
        else {
          const state = await request<RoomState>("/api/room");
          if (!writing.current && !pending.current) sync(state);
        }
      } catch {
        if (!writing.current) setOffline(true);
      }
    } while (pending.current && !writing.current);
    inFlight.current = false;
  }, [publicOnly, sync, updateMap]);

  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let retry: number | undefined;
    let attempts = 0;
    function connect() {
      if (stopped) return;
      const url = new URL("/api/ws", location.origin);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      if (publicOnly) url.searchParams.set("public", "1");
      socket = new WebSocket(url);
      let initial = true;
      socket.onmessage = ({ data }) => {
        const event: RoomEvent = JSON.parse(data);
        attempts = 0;
        if (event.type === "room") updateMap(event);
        // Private receipt and inbox details never travel in a broadcast.
        if (!publicOnly && (initial || event.type === "cheer" || event.self)) void refresh();
        initial = false;
      };
      socket.onclose = () => {
        if (stopped) return;
        retry = window.setTimeout(connect, Math.min(15000, 600 * 2 ** attempts++) + Math.random() * 350);
        void refresh();
      };
    }
    // Set the guest cookie before opening the private channel.
    void refresh().then(connect);
    const tick = window.setInterval(() => setNow(Date.now() + offset.current), 500);
    let lastCheck = Date.now();
    const poll = window.setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN || Date.now() - lastCheck >= 30000) {
        lastCheck = Date.now();
        void refresh();
      }
    }, 4000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearInterval(tick);
      clearInterval(poll);
      socket?.close();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [refresh, publicOnly, updateMap]);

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
  return { room, seats: snapshot?.seats, now, busy, offline, refresh, change };
}
