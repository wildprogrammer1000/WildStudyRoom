import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { previousSource } from "../lib/streamer.ts";
import { api, identify, json } from "./api.ts";
import { roomEvents } from "./events.ts";
import { openStore } from "./store.ts";

type ServerOptions = {
  buildId?: string;
  databasePath: string;
  publicOrigin?: string;
  dev?: boolean;
  frontend?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
};

export function createRoomServer(options: ServerOptions) {
  const origin = options.publicOrigin ? new URL(options.publicOrigin) : undefined;
  if (
    origin &&
    (!["https:", "http:"].includes(origin.protocol) ||
      origin.pathname !== "/" ||
      origin.username ||
      origin.password ||
      origin.search ||
      origin.hash)
  ) {
    throw new Error("PUBLIC_ORIGIN must be a single HTTP(S) origin without path or credentials");
  }
  const store = openStore(options.databasePath);
  const events = roomEvents(store);
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (req, res) => {
    const nonce = randomBytes(18).toString("base64");
    const policy = [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'${options.dev ? " 'unsafe-eval'" : ""}`,
      origin
        ? `connect-src 'self' ${origin.protocol === "https:" ? "wss" : "ws"}://${origin.host}`
        : "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "form-action 'self'",
    ].join("; ");
    res.setHeader("Content-Security-Policy", policy);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    try {
      const url = URL.parse(req.url ?? "/", "http://localhost");
      if (!url) return json(res, 400, { error: "잘못된 주소예요." });
      const redirect = previousSource(url.pathname);
      if (redirect && (req.method === "GET" || req.method === "HEAD")) {
        res.writeHead(308, { Location: redirect + url.search, "X-Robots-Tag": "noindex" }).end();
        return;
      }
      if (/^\/(?:api\/)?(?:verify|connect|live|admin|inquiries)(?:\/|$)/.test(url.pathname)) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
      }
      if (url.pathname === "/healthz") {
        store.check();
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return await api(req, res, url, store, events, origin?.origin);
      }
      if (!options.frontend) return json(res, 404, { error: "Not found" });
      // App Router reads the nonce from the request policy when rendering scripts.
      req.headers["content-security-policy"] = policy;
      await options.frontend(req, res);
    } catch (error) {
      if (error instanceof URIError) return json(res, 400, { error: "잘못된 주소예요." });
      console.error("Study room request failed", error instanceof Error ? error.name : "unknown");
      if (!res.headersSent)
        json(res, 503, { error: "스터디카페에 연결할 수 없어요. 잠시 후 다시 시도해 주세요." });
      else res.destroy();
    }
  });
  server.once("listening", () => store.activateBuild(options.buildId ?? "development"));
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    try {
      const url = URL.parse(req.url ?? "/", "http://localhost");
      // Next attaches its own upgrade handler for the development HMR socket.
      if (options.dev && url?.pathname.startsWith("/_next/")) return;
      if (url?.pathname !== "/api/ws") {
        socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        return;
      }
      if (req.headers.origin !== (origin?.origin ?? `http://${req.headers.host}`)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      const timer = url.searchParams.get("timer");
      if (timer !== null) return events.upgrade(req, socket, head, { timer });
      const guest =
        url.searchParams.get("public") === "1" ? null : identify(req, store, origin?.protocol === "https:");
      events.upgrade(req, socket, head, { guestKey: guest?.key });
    } catch {
      socket.destroy();
    }
  });
  // HTTP close waits for upgraded sockets, so release them before the close event.
  const close = server.close.bind(server);
  server.close = (callback) => {
    events.close();
    return close(callback);
  };
  server.once("close", store.close);
  return server;
}
