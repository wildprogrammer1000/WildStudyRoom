import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import type { RoomEvent } from "../lib/room.ts";
import type { Store } from "./store.ts";

export function roomSnapshot(store: Store, now = Date.now()): RoomEvent {
  return { type: "room", now, seats: store.seats(now) };
}

export function roomEvents(store: Store) {
  const sockets = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    perMessageDeflate: false,
    maxPayload: 1024,
  });
  const clients = new Map<WebSocket, { guestKey?: string; alive: boolean }>();
  let expiry: ReturnType<typeof setTimeout> | undefined;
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

  // Also schedule expiry with zero listeners so private messages do not
  // survive a session simply because the last open browser was closed.
  function scheduleExpiry(now: number) {
    clearTimeout(expiry);
    const next = store.nextExpiry(now);
    if (next !== null) {
      expiry = setTimeout(
        () => {
          const current = Date.now();
          store.cheers.purge(current);
          notify(current);
        },
        Math.max(1, next - Date.now()),
      ).unref();
    }
  }
  const start = Date.now();
  store.cheers.purge(start);
  scheduleExpiry(start);

  function notify(now: number, actor?: string) {
    if (closed) return;
    const state = roomSnapshot(store, now);
    const snapshot = JSON.stringify(state);
    // Only the actor's linked devices need to fetch new private state.
    const personal = JSON.stringify({ ...state, self: true });
    for (const [client, listener] of clients) {
      send(client, actor && listener.guestKey === actor ? personal : snapshot);
    }
    scheduleExpiry(now);
  }

  function cheer(recipient: string) {
    const event: RoomEvent = { type: "cheer" };
    for (const [client, state] of clients) {
      if (state.guestKey === recipient) send(client, JSON.stringify(event));
    }
  }

  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, guestKey?: string) {
    if (closed) return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (client) => {
      const state = { guestKey, alive: true };
      clients.set(client, state);
      client.on("pong", () => {
        state.alive = true;
      });
      client.once("close", () => clients.delete(client));
      client.on("error", () => client.terminate());
      // All mutations use the origin-checked HTTP API, never this feed.
      client.on("message", () => client.close(1008, "Read-only feed"));
      send(client, JSON.stringify(roomSnapshot(store)));
    });
  }

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(expiry);
    clearInterval(heartbeat);
    for (const client of clients.keys()) {
      client.close(1001);
      const limit = setTimeout(() => client.terminate(), 1000).unref();
      client.once("close", () => clearTimeout(limit));
    }
    sockets.close();
  }

  return { upgrade, notify, cheer, close };
}

export type RoomEvents = ReturnType<typeof roomEvents>;
