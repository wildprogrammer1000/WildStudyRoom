import type { ServerResponse } from "node:http";
import type { Store } from "./store.ts";

const update = "data: update\n\n";

export function roomEvents(store: Store) {
  const clients = new Set<ServerResponse>();
  let expiry: ReturnType<typeof setTimeout> | undefined;

  function send(message: string) {
    for (const client of clients) {
      // A lagging listener can reconnect and get the current snapshot.
      if (!client.write(message)) client.destroy();
    }
  }
  const heartbeat = setInterval(() => send(": ping\n\n"), 20_000).unref();

  function scheduleExpiry() {
    clearTimeout(expiry);
    if (!clients.size) return;
    const next = store.nextExpiry(Date.now());
    if (next !== null) expiry = setTimeout(notify, Math.max(1, next - Date.now())).unref();
  }

  function notify() {
    send(update);
    scheduleExpiry();
  }

  function subscribe(res: ServerResponse) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.write(update);
    clients.add(res);
    if (clients.size === 1) scheduleExpiry();
    res.once("close", () => {
      clients.delete(res);
      if (!clients.size) clearTimeout(expiry);
    });
  }

  function close() {
    clearTimeout(expiry);
    clearInterval(heartbeat);
    for (const client of clients) client.end();
    clients.clear();
  }

  return { subscribe, notify, close };
}
