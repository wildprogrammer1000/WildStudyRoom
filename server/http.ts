import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { previousSource } from "../lib/streamer.ts";
import { api, identify, json } from "./api.ts";
import { roomEvents } from "./events.ts";
import { openStore } from "./store.ts";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

async function serveFile(req: IncomingMessage, res: ServerResponse, path: string, root: string) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  root = await realpath(root).catch(() => root);
  const file = extname(path) ? path : "/index.html";
  const type = types[extname(file).toLowerCase()];
  const target = resolve(root, "." + file);
  const source = type && target.startsWith(root + sep) && (await realpath(target).catch(() => ""));
  const body = source && source.startsWith(root + sep) && (await readFile(source).catch(() => null));
  if (!body) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": body.length,
    "Cache-Control": file.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
  });
  res.end(req.method === "HEAD" ? undefined : body);
}

export function createRoomServer(options: { databasePath: string; publicOrigin?: string; dist?: string }) {
  const root = resolve(options.dist ?? "dist");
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
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        origin
          ? `connect-src 'self' ${origin.protocol === "https:" ? "wss" : "ws"}://${origin.host}`
          : "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "form-action 'self'",
      ].join("; "),
    );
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
      if (/^\/(?:api\/)?(?:verify|connect|streamer)(?:\/|$)/.test(url.pathname)) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
      }
      if (url.pathname === "/healthz") {
        store.check();
        return json(res, 200, { ok: true });
      }
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        return await api(req, res, url, store, events, origin?.origin);
      }
      await serveFile(req, res, decodeURIComponent(url.pathname), root);
    } catch (error) {
      if (error instanceof URIError) return json(res, 400, { error: "잘못된 주소예요." });
      console.error("Study room request failed", error instanceof Error ? error.name : "unknown");
      if (!res.headersSent)
        json(res, 503, { error: "스터디룸에 연결할 수 없어요. 잠시 후 다시 시도해 주세요." });
      else res.destroy();
    }
  });
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    try {
      const url = URL.parse(req.url ?? "/", "http://localhost");
      if (url?.pathname !== "/api/ws") {
        socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        return;
      }
      if (req.headers.origin !== (origin?.origin ?? `http://${req.headers.host}`)) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      const guest =
        url.searchParams.get("public") === "1" ? null : identify(req, store, origin?.protocol === "https:");
      events.upgrade(req, socket, head, guest?.key);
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
