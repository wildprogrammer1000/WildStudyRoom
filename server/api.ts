import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { CAPACITY, DURATIONS } from "../lib/room.ts";
import { nicknameError } from "../lib/nickname.ts";
import { deviceApi, resolveGuest } from "./devices.ts";
import { managementApi } from "./management.ts";
import { guestNumber } from "./guest.ts";
import { roomSnapshot, type RoomEvents } from "./events.ts";
import type { Change, Guest, Store } from "./store.ts";

const receiptId = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

export function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
  });
  res.end(JSON.stringify(body));
}

export function identify(
  req: IncomingMessage,
  store: Store,
  secure: boolean,
  res?: ServerResponse,
): Guest | null {
  const name = secure ? "__Host-study_guest" : "study_guest";
  let token = req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + "="))
    ?.slice(name.length + 1);
  let fresh = false;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    if (!res || req.method !== "GET") return null;
    token = randomBytes(32).toString("base64url");
    fresh = true;
    res.setHeader(
      "Set-Cookie",
      `${name}=${token}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
  }
  // Only the digest is stored. The four-digit label can collide and is
  // never accepted for access to receipts.
  const key = createHash("sha256").update(token).digest("hex");
  if (fresh && req.url?.split("?")[0] === "/api/room") store.management.register(key, Date.now());
  return resolveGuest(store.db, { key, number: guestNumber(key) });
}

export async function readBody(req: IncomingMessage, limit = 1024) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
}

function validSeat(seat: unknown): seat is number {
  return typeof seat === "number" && Number.isInteger(seat) && seat >= 1 && seat <= CAPACITY;
}

function readChange(method: string | undefined, body: Record<string, unknown>): Change | null {
  const { seat, minutes, id, expectedEndsAt } = body;
  if (method === "PATCH" && "mode" in body) {
    const { mode, expectedRevision } = body;
    if (
      typeof id !== "string" ||
      !receiptId.test(id) ||
      (mode !== "study" && mode !== "rest") ||
      typeof expectedRevision !== "number" ||
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      minutes !== undefined ||
      expectedEndsAt !== undefined
    )
      return null;
    return { kind: "mode", id: id.toLowerCase(), mode, expectedRevision };
  }
  if (method === "PATCH") {
    if (
      typeof id !== "string" ||
      !receiptId.test(id) ||
      typeof minutes !== "number" ||
      typeof expectedEndsAt !== "number" ||
      !Number.isSafeInteger(expectedEndsAt)
    )
      return null;
    return { kind: "extend", id: id.toLowerCase(), minutes, expectedEndsAt };
  }
  if (method === "DELETE") {
    return typeof id === "string" && id.length === 36 ? { kind: "leave", id } : null;
  }
  if (!validSeat(seat) || typeof minutes !== "number" || !DURATIONS.some((value) => value === minutes)) {
    return null;
  }
  return { kind: "enter", seat, minutes };
}

export async function api(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  store: Store,
  events: RoomEvents,
  publicOrigin?: string,
) {
  const fail = (status: number, error: string) => json(res, status, { error });
  const { pathname } = url;
  const reading = req.method === "GET";
  const management = pathname.startsWith("/api/admin/") || pathname === "/api/inquiries";
  const devices = pathname.startsWith("/api/devices/");
  const cheers = pathname === "/api/cheers";
  const status = pathname === "/api/status";
  const nickname = pathname === "/api/nickname" || pathname === "/api/nickname/check";
  const verification = pathname.startsWith("/api/verify/");
  const timer = pathname === "/api/timer";
  const room = pathname === "/api/room";
  const readOnly = ["/api/history", "/api/rankings", "/api/seats", "/api/version"].includes(pathname);
  if (!management && !timer && !room && !devices && !cheers && !status && !nickname && !verification && !readOnly) {
    return fail(404, "요청한 경로를 찾을 수 없어요.");
  }
  const methods = timer
    ? ["GET", "POST"]
    : room
      ? ["GET", "POST", "PATCH", "DELETE"]
      : devices || cheers || status || nickname
        ? ["POST"]
        : ["GET"];
  if (!management && !methods.includes(req.method ?? "")) {
    res.setHeader("Allow", methods.join(", "));
    return fail(405, "지원하지 않는 요청 방식이에요.");
  }
  if (pathname === "/api/version") return json(res, 200, { version: store.currentBuild() });
  if (pathname === "/api/seats") {
    const notices = store.management.notices();
    return json(res, 200, { ...roomSnapshot(store), ...(notices.length && { notices }) });
  }
  if (verification) {
    // A receipt's full random UUID is the read-only share link. Never use the
    // eight-character display number or a public occupancy marker for lookup.
    const id = pathname.slice("/api/verify/".length);
    const now = Date.now();
    const receipt = receiptId.test(id) ? store.verify(id.toLowerCase(), now) : null;
    return receipt ? json(res, 200, { now, receipt }) : fail(404, "스터디 티켓을 찾을 수 없어요.");
  }
  if (!reading) {
    const origin = publicOrigin ?? `http://${req.headers.host}`;
    if (req.headers.origin && req.headers.origin !== origin) {
      return fail(403, "스터디카페 화면에서 다시 시도해 주세요.");
    }
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return fail(415, "잘못된 요청 형식이에요.");
    }
    if (Number(req.headers["content-length"]) > (management ? 16384 : 1024)) return fail(413, "요청이 너무 길어요.");
  }

  if (management) return managementApi(req, res, url, store, events, publicOrigin);
  if (timer) {
    const source = url.searchParams.get("source");
    if (reading) {
      if (source === null) {
        const result = store.timers.lookup(req.headers.authorization);
        return result ? json(res, 200, result) : fail(401, "방송 제어 키가 필요해요.");
      }
      const snapshot = store.timers.read(source);
      return snapshot ? json(res, 200, snapshot) : fail(404, "송출 주소를 확인해 주세요.");
    }
    if (source !== null) return fail(403, "송출 주소는 읽기 전용이에요.");
    const body = await readBody(req).catch(() => null);
    if (!body) return fail(400, "타이머 요청을 확인해 주세요.");
    const result = store.timers.control(req.headers.authorization, body);
    if (!result.snapshot) return fail(result.status, result.error);
    if (body.action !== "open") events.timer(result.snapshot);
    return json(res, 200, result.snapshot);
  }

  const secure = publicOrigin?.startsWith("https:") ?? false;
  const guest = identify(req, store, secure, res);
  if (!guest) return fail(401, "사용자 쿠키가 필요해요. 쿠키를 허용하고 새로고침해 주세요.");
  if (devices) return await deviceApi(req, res, url, store.db, guest, secure);
  if (pathname === "/api/rankings") {
    const period = url.searchParams.get("period") ?? "weekly";
    if (period !== "daily" && period !== "weekly" && period !== "monthly") {
      return fail(400, "랭킹 기간을 확인해 주세요.");
    }
    return json(res, 200, store.rankings.read(guest, period, Date.now()));
  }
  if (pathname === "/api/history") {
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return fail(400, "조회할 기록 위치를 확인해 주세요.");
    return json(res, 200, store.history(guest, Date.now(), offset));
  }
  if (reading) return json(res, 200, store.room(guest, Date.now()));
  const body = await readBody(req).catch(() => null);
  if (!body) return fail(400, "요청 내용을 확인해 주세요.");
  const now = Date.now();
  if (nickname) {
    const name = typeof body.nickname === "string" ? body.nickname.normalize("NFC") : "";
    const error = nicknameError(name);
    if (error) return fail(400, error);
    const checking = pathname === "/api/nickname/check";
    const accepted = checking
      ? store.profiles.available(guest.key, name)
      : store.profiles.save(guest.key, name);
    if (!accepted) return fail(409, "이미 사용 중인 닉네임이에요.");
    if (checking) return json(res, 200, { available: true });
    store.management.register(guest.key, now);
    events.notifyGuest(guest.key, "profile");
    return json(res, 200, store.room(guest, now));
  }
  if (cheers) {
    const { seat, visit, message } = body;
    if (!validSeat(seat) || typeof visit !== "string" || typeof message !== "string") {
      return fail(400, "좌석과 메시지를 확인해 주세요.");
    }
    const result = store.cheers.send(guest.key, seat, visit, message, now);
    if (result.error !== undefined) return fail(result.status, result.error);
    events.notifyGuest(result.recipient, "cheer");
    return json(res, 200, { ok: true });
  }
  let change: Change | null;
  if (status) {
    const { id, message } = body;
    if (typeof id !== "string" || !receiptId.test(id) || typeof message !== "string") {
      return fail(400, "이용 기록과 공부 상태를 확인해 주세요.");
    }
    change = { kind: "status", id: id.toLowerCase(), message };
  } else {
    change = readChange(req.method, body);
    if (!change) return fail(400, "좌석 번호와 이용 기록을 확인해 주세요.");
  }
  const result = store.room(guest, now, change);
  if ("error" in result) return fail(result.status ?? 409, result.error);
  store.management.register(guest.key, now);
  json(res, 200, result);
  events.notify(now, guest.key);
}
