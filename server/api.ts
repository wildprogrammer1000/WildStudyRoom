import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { CAPACITY, DURATIONS } from "../lib/room.ts";
import type { Change, Guest, Store } from "./store.ts";

export function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    Vary: "Cookie",
  });
  res.end(JSON.stringify(body));
}

function identify(req: IncomingMessage, res: ServerResponse, secure: boolean): Guest | null {
  const name = secure ? "__Host-study_guest" : "study_guest";
  let token = req.headers.cookie
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(name + "="))
    ?.slice(name.length + 1);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    if (req.method !== "GET") return null;
    token = randomBytes(32).toString("base64url");
    res.setHeader(
      "Set-Cookie",
      `${name}=${token}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`,
    );
  }
  // Only the digest is stored. The four-digit label can collide and is
  // never accepted for access to receipts.
  const digest = createHash("sha256").update(token).digest();
  const number = String(digest.readUInt32BE() % 10_000).padStart(4, "0");
  return { key: digest.toString("hex"), number };
}

async function readChange(req: IncomingMessage): Promise<Change | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024) return null;
    chunks.push(chunk);
  }
  const data: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (!data || typeof data !== "object") return null;
  const { seat, minutes, id } = data as Record<string, unknown>;
  if (req.method === "DELETE") {
    return typeof id === "string" && id.length === 36 ? { kind: "leave", id } : null;
  }
  if (
    typeof seat !== "number" ||
    !Number.isInteger(seat) ||
    seat < 1 ||
    seat > CAPACITY ||
    typeof minutes !== "number" ||
    !DURATIONS.some((value) => value === minutes)
  )
    return null;
  return { kind: "enter", seat, minutes };
}

export async function api(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  store: Store,
  notifyChange: () => void,
  publicOrigin?: string,
) {
  const fail = (status: number, error: string) => json(res, status, { error });
  const { pathname } = url;
  if (pathname !== "/api/room" && pathname !== "/api/history") {
    return fail(404, "요청한 경로를 찾을 수 없어요.");
  }
  const reading = req.method === "GET";
  if (!reading && (pathname !== "/api/room" || !["POST", "DELETE"].includes(req.method ?? ""))) {
    res.setHeader("Allow", pathname === "/api/room" ? "GET, POST, DELETE" : "GET");
    return fail(405, "지원하지 않는 요청 방식이에요.");
  }
  if (!reading) {
    const origin = publicOrigin ?? `http://${req.headers.host}`;
    if (req.headers.origin && req.headers.origin !== origin) {
      return fail(403, "스터디룸 화면에서 다시 시도해 주세요.");
    }
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return fail(415, "잘못된 요청 형식이에요.");
    }
    if (Number(req.headers["content-length"]) > 1024) return fail(413, "요청이 너무 길어요.");
  }

  const guest = identify(req, res, publicOrigin?.startsWith("https:") ?? false);
  if (!guest) return fail(401, "게스트 쿠키가 필요해요. 쿠키를 허용하고 새로고침해 주세요.");
  if (pathname === "/api/history") {
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return fail(400, "조회할 기록 위치를 확인해 주세요.");
    return json(res, 200, store.history(guest, Date.now(), offset));
  }
  if (reading) return json(res, 200, store.room(guest, Date.now()));
  const change = await readChange(req).catch(() => null);
  if (!change) return fail(400, "좌석 번호와 이용 기록을 확인해 주세요.");
  const result = store.room(guest, Date.now(), change);
  if ("error" in result) return fail(409, result.error);
  json(res, 200, result);
  notifyChange();
}
