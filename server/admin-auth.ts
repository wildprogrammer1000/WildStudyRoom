import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type { IncomingMessage, ServerResponse } from "node:http";
import { ADMIN_PASSWORD_MIN, type AdminSession } from "../lib/management.ts";

const derive = promisify(scrypt);
const random = () => randomBytes(32).toString("base64url");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const lifetime = 8 * 3600;

export function openAdminAuth(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS administrators (
      username TEXT PRIMARY KEY, salt TEXT NOT NULL, hash BLOB NOT NULL, setup_code TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL
    ) STRICT;
  `);
  const read = db.prepare("SELECT salt, hash, setup_code FROM administrators WHERE username='admin'");
  if (!read.get()) {
    const salt = random();
    db.prepare("INSERT OR IGNORE INTO administrators VALUES ('admin', ?, ?, ?)").run(
      salt,
      scryptSync("password", salt, 64),
      random(),
    );
  }
  const valid = db.prepare("SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires_at>?");
  const remove = db.prepare("DELETE FROM admin_sessions WHERE token_hash=? OR expires_at<=?");
  const attempts = new Map<string, number[]>();
  let checking = 0;

  return async function authenticate(
    req: IncomingMessage,
    res: ServerResponse,
    origin: string | undefined,
    route: string,
    data: Record<string, unknown>,
  ): Promise<AdminSession | { status: number; error: string }> {
    const secure = origin?.startsWith("https:") ?? false;
    const name = secure ? "__Host-study_admin" : "study_admin";
    const prefix = name + "=";
    const token = req.headers.cookie
      ?.split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(prefix))
      ?.slice(prefix.length);
    const key = digest(token ?? "");
    const cookie = (value: string, seconds: number) =>
      res.setHeader(
        "Set-Cookie",
        `${prefix}${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure ? "; Secure" : ""}`,
      );
    const account = read.get()!;
    const mustChange = account.setup_code !== null;
    const host = origin ? new URL(origin).hostname : req.headers.host?.split(":")[0];
    const local =
      (host === "localhost" || host === "127.0.0.1" || host === "[::1]") &&
      !req.headers["x-forwarded-for"] &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");
    const needsCode = mustChange && !local;
    const loggedIn = !!valid.get(key, Date.now());
    const unauthorized = { status: 401, error: "관리자 로그인이 필요해요." };
    if (route === "session") return { loggedIn, mustChange, needsCode };
    if (route === "logout") {
      remove.run(key, Date.now());
      cookie("", 0);
      return { loggedIn: false, mustChange, needsCode };
    }
    if (route !== "login" && !loggedIn) return unauthorized;
    if (route !== "login" && route !== "password") {
      if (mustChange) return { status: 403, error: "먼저 초기 비밀번호를 변경해 주세요." };
      return { loggedIn, mustChange, needsCode };
    }

    // Bound both repeated attempts and concurrent memory-intensive password checks.
    const ip = String((origin && req.headers["x-forwarded-for"]) || req.socket.remoteAddress);
    const now = Date.now();
    for (const [address, times] of attempts) if (times.at(-1)! <= now - 60000) attempts.delete(address);
    const recent = (attempts.get(ip) ?? []).filter((time) => time > now - 60000);
    if (recent.length >= 6 || checking >= 3) return { status: 429, error: "잠시 후 다시 시도해 주세요." };
    attempts.set(ip, [...recent, now]);
    const password = data.password;
    if (typeof password !== "string" || !password || password.length > 128)
      return { status: 400, error: "비밀번호를 확인해 주세요." };
    checking++;
    try {
      const hash = (await derive(password, String(account.salt), 64)) as Buffer;
      if (
        !timingSafeEqual(hash, account.hash as Uint8Array) ||
        (route === "login" && data.username !== "admin")
      )
        return route === "password"
          ? { status: 403, error: "현재 비밀번호가 올바르지 않아요." }
          : { status: 401, error: "아이디 또는 비밀번호가 올바르지 않아요." };
      if (needsCode && route === "login" && data.code !== account.setup_code)
        return { status: 403, error: "서버의 초기 설정 코드를 확인해 주세요." };
      let replacement;
      if (route === "password") {
        const next = data.newPassword;
        if (
          typeof next !== "string" ||
          next.trim().length < ADMIN_PASSWORD_MIN ||
          next.length > 128 ||
          next === password ||
          next === "password"
        )
          return { status: 400, error: `기존과 다른 비밀번호를 ${ADMIN_PASSWORD_MIN}~128자로 입력해 주세요.` };
        const salt = random();
        replacement = { salt, hash: (await derive(next, salt, 64)) as Buffer };
      }
      if (account.salt !== read.get()?.salt || (replacement && !valid.get(key, Date.now())))
        return unauthorized;
      const value = random();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (replacement) {
          db.prepare("UPDATE administrators SET salt=?, hash=?, setup_code=NULL WHERE username='admin'").run(
            replacement.salt,
            replacement.hash,
          );
          db.exec("DELETE FROM admin_sessions");
        } else remove.run(key, Date.now());
        db.prepare("INSERT INTO admin_sessions VALUES (?, ?)").run(
          digest(value),
          Date.now() + lifetime * 1000,
        );
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      attempts.delete(ip);
      cookie(value, lifetime);
      return { loggedIn: true, mustChange: mustChange && !replacement, needsCode: false };
    } finally {
      checking--;
    }
  };
}
