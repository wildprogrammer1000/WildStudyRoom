import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRoomServer } from "../server/http.ts";

const dist = mkdtempSync(join(tmpdir(), "studyroom-http-"));
const server = createRoomServer({ databasePath: ":memory:", dist });
let origin;
before(async () => {
  writeFileSync(join(dist, "index.html"), "<title>WildWebCam</title>");
  writeFileSync(join(dist, "test.woff2"), "font");
  server.listen(Number(process.env.STUDYROOM_TEST_PORT ?? 0), "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
  rmSync(dist, { recursive: true });
});

async function call(cookie, method = "GET", body, path = "/api/room", extra = {}) {
  const response = await fetch(new URL(path, origin), {
    method,
    redirect: "error",
    headers: { ...(cookie && { cookie }), origin, "content-type": "application/json", ...extra },
    body: body && JSON.stringify(body),
  });
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  return { status: response.status, data: await response.json(), headers: response.headers };
}

async function login(t) {
  const { data, status, headers } = await call();
  assert.equal(status, 200);
  assert.match(data.guest, /^\d{4}$/);
  assert.equal(data.active, null);
  const setCookie = headers.get("set-cookie");
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /Max-Age=31536000/i);
  const cookie = setCookie.split(";")[0];
  t.after(async () => {
    const { active } = (await call(cookie)).data;
    if (active) await call(cookie, "DELETE", { id: active.id });
  });
  return { cookie, ...data };
}

test("HTTP: only one guest wins a seat; checkout, history and retry are private", async (t) => {
  const guests = await Promise.all([login(t), login(t)]);
  const seat = Array.from({ length: 24 }, (_, i) => 24 - i).find((n) => !guests[0].occupied.includes(n));
  assert.ok(seat, "Preview needs a free seat");
  const body = { seat, minutes: 90 };
  const entries = await Promise.all(guests.map((g) => call(g.cookie, "POST", body)));
  assert.deepEqual(entries.map((r) => r.status).sort(), [200, 409]);
  const winner = entries.findIndex((r) => r.status === 200);
  const good = guests[winner].cookie;
  const other = guests[1 - winner].cookie;
  const { active } = entries[winner].data;
  assert.equal(active.seat, seat);
  assert.equal(active.minutes, 90);
  assert.equal(active.endsAt - active.startedAt, 90 * 60_000);
  assert.deepEqual((await call(good)).data.active, active);
  const observer = (await call(other)).data;
  assert.ok(observer.occupied.includes(seat));
  assert.equal(observer.active, null);
  assert.equal((await call(other, "DELETE", { id: active.id })).status, 409);
  assert.equal((await call(other, "GET", null, "/api/history")).data.count, 0);
  assert.equal((await call(good, "DELETE", { id: active.id })).data.active, null);
  assert.equal((await call(good, "DELETE", { id: active.id })).status, 409);
  const history = (await call(good, "GET", null, "/api/history?offset=0")).data;
  assert.equal(history.count, 1);
  assert.equal(history.items[0].id, active.id);
  assert.equal(history.totalMs, history.items[0].leftAt - active.startedAt);
  assert.equal((await call(other, "POST", body)).status, 200);
});

test("HTTP: no-cookie, cross-origin and invalid writes cannot acquire seats", async (t) => {
  const { cookie } = await login(t);
  const body = { seat: 1, minutes: 30 };
  assert.equal((await call(null, "POST", body)).status, 401);
  const crossOrigin = await fetch(new URL("/api/room", origin), {
    method: "POST",
    headers: { cookie, origin: "https://other.example", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(
    (await call(cookie, "POST", body, "/api/room", { "content-type": "text/plain" })).status,
    415,
  );
  assert.equal((await call(cookie, "GET", null, "/api/history?offset=-1")).status, 400);
  for (const data of [
    { seat: 25, minutes: 60 },
    { seat: 1, minutes: 100 },
    { seat: "1", minutes: 30 },
  ]) {
    assert.equal((await call(cookie, "POST", data)).status, 400);
  }
  assert.equal((await call(cookie, "GET", null, "/api/history")).data.count, 0);
});

test(
  "HTTP: SSE invalidates connected clients without broadcasting receipts or identity",
  { timeout: 5000 },
  async (t) => {
    const { cookie } = await login(t);
    const connection = new AbortController();
    t.after(() => connection.abort());
    const feed = await fetch(new URL("/api/events", origin), { signal: connection.signal });
    assert.match(feed.headers.get("content-type"), /text\/event-stream/);
    assert.equal(feed.headers.get("set-cookie"), null);
    const reader = feed.body.pipeThrough(new TextDecoderStream()).getReader();
    const update = async () => assert.equal((await reader.read()).value, "data: update\n\n");
    await update();
    const { data } = await call(cookie, "POST", { seat: 1, minutes: 30 });
    await update();
    await call(cookie, "DELETE", { id: data.active.id });
    await update();
  },
);

test("HTTP: health, SPA fallback, MIME and missing asset responses", async () => {
  assert.deepEqual((await call(null, "GET", null, "/healthz")).data, { ok: true });
  const page = await fetch(new URL("/live", origin));
  assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
  assert.match(await page.text(), /WildWebCam/);
  const font = await fetch(new URL("/test.woff2", origin));
  assert.equal(font.headers.get("content-type"), "font/woff2");
  assert.equal((await fetch(new URL("/missing.png", origin))).status, 404);
  assert.equal((await fetch(new URL("/api/missing", origin))).status, 404);
});

test("HTTP: configured public HTTPS origin gives a secure host-only cookie and permits writes", async (t) => {
  const publicOrigin = "https://study.example";
  const app = createRoomServer({ databasePath: ":memory:", publicOrigin });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const url = `http://127.0.0.1:${app.address().port}/api/room`;
  const result = await fetch(url);
  const header = result.headers.get("set-cookie");
  assert.match(header, /^__Host-study_guest=/);
  assert.match(header, /; Secure/);
  const post = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: header.split(";")[0], origin: publicOrigin },
    body: JSON.stringify({ seat: 8, minutes: 120 }),
  });
  assert.equal(post.status, 200);
});
