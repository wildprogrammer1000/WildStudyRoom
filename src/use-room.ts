import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomEvent, RoomState, SeatSnapshot } from "../lib/room";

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

export function useRoom(publicOnly: boolean, initial?: SeatSnapshot) {
  const [notices, setNotices] = useState(initial?.notices);
  const [inquiryRevision, setInquiryRevision] = useState(0);
  const noticeTime = useRef(initial?.now ?? 0);
  const updateNotices = useCallback(({ now, notices }: SeatSnapshot) => {
    if (now < noticeTime.current) return;
    noticeTime.current = now;
    setNotices(notices);
  }, []);
  const [room, setRoom] = useState<RoomState>();
  const [snapshot, setSnapshot] = useState<SeatSnapshot | undefined>(initial);
  const [now, setNow] = useState(initial?.now ?? 0);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const offset = useRef(0);
  const latest = useRef(0);
  const inFlight = useRef<Promise<void> | null>(null);
  const pending = useRef(false);
  const writing = useRef(false);

  const updateMap = useCallback((state: SeatSnapshot) => {
    // A response that was already in flight must not undo a newer socket update.
    if (state.now < latest.current) return;
    latest.current = state.now;
    offset.current = state.now - Date.now();
    setSnapshot({ now: state.now, seats: state.seats, todayUsers: state.todayUsers });
    setNow(state.now);
    setOffline(false);
  }, []);

  const sync = useCallback(
    (state: RoomState) => {
      updateNotices(state);
      setRoom(state);
      updateMap(state);
    },
    [updateMap, updateNotices],
  );

  const refresh = useCallback(async () => {
    if (inFlight.current || writing.current) {
      pending.current = true;
      return inFlight.current ?? undefined;
    }
    async function read() {
      do {
        pending.current = false;
        try {
          if (publicOnly) {
            const snapshot = await request<SeatSnapshot>("/api/seats");
            updateNotices(snapshot);
            updateMap(snapshot);
          } else {
            const state = await request<RoomState>("/api/room");
            if (!writing.current && !pending.current) sync(state);
          }
        } catch {
          if (!writing.current) setOffline(true);
        }
      } while (pending.current && !writing.current);
    }
    inFlight.current = read().finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, [publicOnly, sync, updateMap, updateNotices]);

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
        if (event.type === "notices") return updateNotices(event);
        if (event.type === "inquiry") return setInquiryRevision((n) => n + 1);
        if (event.type === "room") updateMap(event);
        // Catch up on replies that may have arrived while the private socket was offline.
        if (initial && !publicOnly) setInquiryRevision((n) => n + 1);
        // Private receipt and inbox details never travel in a broadcast.
        if (initial || (!publicOnly && (event.type !== "room" || event.self))) void refresh();
        initial = false;
      };
      socket.onclose = () => {
        if (stopped) return;
        retry = window.setTimeout(connect, Math.min(15000, 600 * 2 ** attempts++) + Math.random() * 350);
        void refresh();
      };
    }
    // Both Strict Mode mounts must await the same cookie-setting request
    // before opening the private channel.
    void (inFlight.current ?? refresh()).then(connect);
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
  }, [refresh, publicOnly, updateMap, updateNotices]);

  const expires = room?.active?.endsAt;
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(refresh, Math.max(100, expires - Date.now() - offset.current + 100));
    return () => clearTimeout(timer);
  }, [expires, refresh]);

  async function change(
    method: "POST" | "PATCH" | "DELETE",
    data: object,
    path: "/api/room" | "/api/status" | "/api/nickname" = "/api/room",
  ) {
    writing.current = true;
    setBusy(true);
    try {
      const state = await request<RoomState>(path, {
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
  return {
    room,
    notices,
    inquiryRevision,
    seats: snapshot?.seats,
    todayUsers: snapshot?.todayUsers,
    now,
    busy,
    offline,
    refresh,
    change,
  };
}
