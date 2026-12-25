import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { DAY_MS, startOfKoreanDay } from "../lib/kst.ts";
import type { TimerSnapshot } from "../lib/pomodoro.ts";
import type { Notice } from "../lib/management.ts";
import type { RoomEvent } from "../lib/room.ts";
import type { Store } from "./store.ts";

export function roomSnapshot(store: Store, now = Date.now()): RoomEvent {
  return { type: "room", now, todayUsers: store.todayUsers(now), seats: store.seats(now) };
}

export function roomEvents(store: Store) {
  const sockets = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: 1024,
  });
  const clients = new Map<WebSocket, { guestKey?: string; timer?: string; alive: boolean }>();
  let updateTimer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function send(client: WebSocket, message: string) {
    if (client.readyState !== WebSocket.OPEN) return;
    // A slow client can reconnect and receive a current, complete snapshot.
    if (client.bufferedAmount > 64 * 1024) return client.terminate();
    client.send(message);
  }

  const heartbeat = setInterval(() => {
    for (const [client, state] of clients) {
      if (!state.alive) {
        client.terminate();
      } else if (client.readyState === WebSocket.OPEN) {
        state.alive = false;
        client.ping();
      }
    }
  }, 25_000).unref();

  // Refresh at Korean midnight even when no one enters or leaves.
  function scheduleUpdate(now: number) {
    clearTimeout(updateTimer);
    const midnight = startOfKoreanDay(now) + DAY_MS;
    const next = Math.min(store.nextExpiry(now) ?? midnight, midnight);
    updateTimer = setTimeout(
      () => {
        const current = Date.now();
        store.purgeVisitData(current);
        notify(current);
      },
      Math.max(1, next - Date.now()),
    ).unref();
  }
  const start = Date.now();
  store.purgeVisitData(start);
  scheduleUpdate(start);

  function notify(now: number, actor?: string) {
    if (closed) return;
    const state = roomSnapshot(store, now);
    const snapshot = JSON.stringify(state);
    // Only the actor's linked devices need to fetch new private state.
    const personal = JSON.stringify({ ...state, self: true });
    for (const [client, listener] of clients) {
      if (listener.timer) continue;
      send(client, actor && listener.guestKey === actor ? personal : snapshot);
    }
    scheduleUpdate(now);
  }

  function notifyGuest(recipient: string, type: "cheer" | "profile" | "inquiry") {
    const event: RoomEvent = { type };
    for (const [client, state] of clients) {
      if (state.guestKey === recipient) send(client, JSON.stringify(event));
    }
  }

  function announce(notices: Notice[]) {
    const payload = JSON.stringify({ type: "notices", now: Date.now(), notices });
    for (const [client, state] of clients) {
      if (!state.timer) send(client, payload);
    }
  }

  function timer(snapshot: TimerSnapshot) {
    const payload = JSON.stringify(snapshot);
    for (const [client, listener] of clients) {
      if (listener.timer === snapshot.source) send(client, payload);
    }
  }

  function upgrade(
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
    channel: { guestKey?: string } | { timer: string },
  ) {
    if (closed) return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (client) => {
      const state = { ...channel, alive: true };
      clients.set(client, state);
      client.on("pong", () => {
        state.alive = true;
      });
      client.once("close", () => clients.delete(client));
      client.on("error", () => client.terminate());
      // All mutations use the origin-checked HTTP API, never this feed.
      client.on("message", () => client.close(1008, "Read-only feed"));
      const initial = "timer" in channel ? store.timers.read(channel.timer) : roomSnapshot(store);
      if (!initial) return client.close(1008, "Unknown timer");
      send(client, JSON.stringify(initial));
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(updateTimer);
    clearInterval(heartbeat);
    for (const client of clients.keys()) {
      client.close(1001);
      const limit = setTimeout(() => client.terminate(), 1000).unref();
      client.once("close", () => clearTimeout(limit));
    }
    sockets.close();
  }

  return { upgrade, notify, notifyGuest, announce, timer, close };
}

export type RoomEvents = ReturnType<typeof roomEvents>;
