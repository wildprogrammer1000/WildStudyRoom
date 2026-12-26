import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { once, on } from "node:events";
import { WebSocket } from "ws";
import { createRoomServer } from "../server/http.ts";

const server = createRoomServer({
  buildId: "test-release",
  databasePath: ":memory:",
  frontend: async (req, res) => {
    assert.equal(req.headers["content-security-policy"], res.getHeader("Content-Security-Policy"));
    res.end("Next frontend");
  },
});
let origin;
before(async () => {
  server.listen(Number(process.env.STUDYROOM_TEST_PORT ?? 0), "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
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

test("HTTP: nickname checks and saves apply the same rules and require a guest", async (t) => {
  const { cookie } = await login(t);
  for (const path of ["/api/nickname/check", "/api/nickname"]) {
    const valid = { nickname: "Study_한글1234" };
    assert.equal((await call(null, "POST", valid, path)).status, 401);
    assert.equal((await call(cookie, "POST", valid, path, { origin: "https://other.example" })).status, 403);
    for (const nickname of [null, 12, "", "A", "123456789012한", "공 백", "공부!", "123", "공부😀",
      "공\u200b부", "_앞", "뒤_", "중__간", "AdMiN", "운영자", "게스트1234", "사용자", "사용자1234"]) {
      assert.equal((await call(cookie, "POST", { nickname }, path)).status, 400, String(nickname));
    }
    assert.equal((await call(cookie, "POST", valid, path)).status, 200);
  }
});

test("HTTP: two successful checks cannot reserve the same normalized nickname twice", async (t) => {
  const guests = await Promise.all([login(t), login(t)]);
  const names = ["집중_A".normalize("NFD"), "집중_a"];
  const write = (i, nickname, check = false) => call(guests[i].cookie, "POST", { nickname },
    check ? "/api/nickname/check" : "/api/nickname");
  for (const [i, name] of names.entries()) {
    assert.equal((await write(i, "기존" + i)).status, 200);
    assert.equal((await write(i, name, true)).data.available, true);
    assert.equal((await call(guests[i].cookie)).data.nickname, "기존" + i);
  }
  const results = await Promise.all(names.map((name, i) => write(i, name)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const winner = results.findIndex(r => r.status === 200);
  const loser = 1 - winner;
  assert.equal(results[winner].data.nickname, names[winner].normalize("NFC"));
  assert.equal((await call(guests[loser].cookie)).data.nickname, "기존" + loser);
  assert.equal((await write(loser, names[loser], true)).status, 409);
  assert.equal((await write(winner, names[loser])).status, 200);
  assert.equal((await write(winner, "새이름")).status, 200);
  assert.equal((await write(loser, names[loser])).status, 200);
});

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
  const exit = (await call(good, "DELETE", { id: active.id })).data;
  assert.equal(exit.active, null);
  assert.deepEqual(exit.checkedOut, { ...active, leftAt: exit.now });
  assert.equal((await call(good, "DELETE", { id: active.id })).status, 409);
  const history = (await call(good, "GET", null, "/api/history?offset=0")).data;
  assert.equal(history.count, 1);
  assert.equal(history.items[0].id, active.id);
  assert.deepEqual(history.items[0], exit.checkedOut);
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

function listen(t, cookie, path = "/api/ws") {
  const socket = new WebSocket(new URL(path, origin.replace("http:", "ws:")), {
    origin,
    headers: cookie ? { cookie } : {},
  });
  const messages = on(socket, "message");
  t.after(() => {
    socket.terminate();
  });
  return async () => JSON.parse((await messages.next()).value[0].toString());
}

test(
  "WebSocket: anonymous seat updates, protected cheer notification, stale visit rejection",
  { timeout: 5000 },
  async (t) => {
    const { cookie, todayUsers } = await login(t);
    const { cookie: sender } = await login(t);
    const recipientFeed = listen(t, cookie);
    const publicFeed = listen(t, cookie, "/api/ws?public=1");
    const anonymous = listen(t);
    const peer = listen(t, sender);
    const feeds = [recipientFeed, publicFeed, anonymous, peer];
    for (const feed of feeds) {
      const snapshot = await feed();
      assert.deepEqual(snapshot, { type: "room", now: snapshot.now, todayUsers, seats: [] });
    }
    const { data: occupied } = await call(cookie, "POST", { seat: 4, minutes: 60 });
    const info = occupied.seats[0];
    assert.deepEqual(info, { seat: 4, endsAt: occupied.active.endsAt, visit: info.visit });
    assert.match(info.visit, /^[a-f0-9]{32}$/);
    assert.notEqual(info.visit, occupied.active.id);
    for (const feed of feeds) {
      assert.deepEqual(await feed(), {
        type: "room",
        now: occupied.now,
        todayUsers: occupied.todayUsers,
        seats: [info],
        ...(feed === recipientFeed ? { self: true } : {}),
      });
    }
    const table = await call(cookie, "GET", null, "/api/seats");
    assert.deepEqual(table.data, {
      type: "room",
      now: table.data.now,
      todayUsers: occupied.todayUsers,
      seats: [info],
    });
    assert.equal((await call(null, "GET", null, "/api/seats")).headers.get("set-cookie"), null);
    const cheer = { seat: 4, visit: info.visit, message: "응원해요! 📚" };
    assert.equal((await call(sender, "POST", cheer, "/api/cheers")).status, 200);
    assert.deepEqual(await recipientFeed(), { type: "cheer" });
    const inbox = (await call(cookie)).data.cheers;
    assert.equal(inbox.length, 1);
    assert.deepEqual(inbox[0], {
      id: inbox[0].id,
      sentAt: inbox[0].sentAt,
      fromSeat: null,
      message: cheer.message,
    });
    assert.deepEqual((await call(sender)).data.cheers, []);
    assert.equal((await call(sender, "POST", cheer, "/api/cheers")).status, 429);
    await call(cookie, "DELETE", { id: occupied.active.id });
    // The next message for every public or unrelated socket must be the
    // checkout, not even a private cheer notification.
    for (const feed of feeds) {
      const snapshot = await feed();
      assert.deepEqual(snapshot, {
        type: "room",
        now: snapshot.now,
        todayUsers: occupied.todayUsers,
        seats: [],
        ...(feed === recipientFeed ? { self: true } : {}),
      });
    }
    const again = await call(cookie, "POST", { seat: 4, minutes: 60 });
    assert.notEqual(again.data.seats[0].visit, info.visit);
    assert.deepEqual(again.data.cheers, []);
    assert.equal((await call(sender, "POST", cheer, "/api/cheers")).status, 409);
  },
);

test("WebSocket: cross-origin and missing Origin are rejected", { timeout: 5000 }, async () => {
  for (const invalid of ["https://other.example", undefined]) {
    const client = new WebSocket(origin.replace("http:", "ws:") + "/api/ws", { origin: invalid });
    await assert.rejects(once(client, "open"), /403/);
  }
});

test("HTTP: cheer input is validated and sender cannot target their own seat", async (t) => {
  const { cookie } = await login(t);
  const { cookie: sender } = await login(t);
  const { data } = await call(cookie, "POST", { seat: 6, minutes: 30 });
  const cheer = { seat: 6, visit: data.seats[0].visit, message: "파이팅!" };
  const path = "/api/cheers";
  assert.equal((await call(null, "POST", cheer, path)).status, 401);
  assert.equal((await call(cookie, "POST", cheer, path)).status, 403);
  assert.equal((await call(sender, "POST", cheer, path, { origin: "https://evil.invalid" })).status, 403);
  for (const message of [5, "", " ".repeat(3), "a".repeat(61), "Hi\nthere", "\u200B", "내용\u202E"]) {
    assert.equal((await call(sender, "POST", { ...cheer, message }, path)).status, 400);
  }
  assert.equal((await call(sender, "POST", { ...cheer, message: "😊".repeat(60) }, path)).status, 200);
});

test("HTTP: only the current guest can change a single-line status of up to 12 graphemes", async (t) => {
  const { cookie } = await login(t);
  const { cookie: other } = await login(t);
  const { data } = await call(cookie, "POST", { seat: 5, minutes: 30 });
  await call(other, "POST", { seat: 6, minutes: 30 });
  const path = "/api/status";
  const body = { id: data.active.id, message: "👩‍💻".repeat(12) };
  assert.equal((await call(null, "POST", body, path)).status, 401);
  assert.equal((await call(cookie, "POST", body, path, { origin: "https://other.example" })).status, 403);
  assert.equal((await call(cookie, "GET", null, path)).status, 405);
  assert.equal((await call(cookie, "POST", { ...body, id: data.seats[0].visit }, path)).status, 400);
  assert.equal((await call(cookie, "POST", body, path)).status, 200);
  assert.equal((await call(other, "POST", { ...body, message: "" }, path)).status, 409);
  for (const message of [null, 5, body.message + "가", "공부\n중", "\u200B", "내용\u202E"]) {
    assert.equal((await call(cookie, "POST", { ...body, message }, path)).status, 400);
  }
  const seats = (await call(other)).data.seats;
  assert.equal(seats[0].status, body.message);
  assert.equal("status" in seats[1], false);
});

test(
  "WebSocket: a public study status follows one visit and stays out of receipt history",
  { timeout: 5000 },
  async (t) => {
    const { cookie } = await login(t);
    const entry = { seat: 10, minutes: 30 };
    const { data: room } = await call(cookie, "POST", entry);
    const { id } = room.active;
    const feed = listen(t, null, "/api/ws?public=1");
    assert.deepEqual((await feed()).seats, room.seats);
    const update = (message) => call(cookie, "POST", { id, message }, "/api/status");
    for (const message of ["  영어 공부  ", "잠시 휴식", "", "집중 중", "   ", "다시 집중"]) {
      const { status, data } = await update(message);
      assert.equal(status, 200);
      const seats = message.trim() ? [{ ...room.seats[0], status: message.trim() }] : room.seats;
      assert.deepEqual(data, { ...room, now: data.now, seats });
      assert.deepEqual(await feed(), { type: "room", now: data.now, todayUsers: room.todayUsers, seats });
      assert.deepEqual((await call(null, "GET", null, "/api/seats")).data.seats, seats);
    }
    assert.deepEqual((await call(null, "GET", null, "/api/verify/" + id)).data.receipt, room.active);
    const { data: exit } = await call(cookie, "DELETE", { id });
    assert.deepEqual((await feed()).seats, []);
    const history = (await call(cookie, "GET", null, "/api/history")).data;
    assert.deepEqual(history.items, [{ ...room.active, leftAt: exit.now }]);
    const next = (await call(cookie, "POST", entry)).data.seats[0];
    assert.notEqual(next.visit, room.seats[0].visit);
    assert.equal("status" in next, false);
    assert.deepEqual((await feed()).seats, [next]);
    assert.equal((await update("이전 탭")).status, 409);
    assert.deepEqual((await call(cookie)).data.seats, [next]);
  },
);

test("HTTP: verification follows one receipt through checkout, without account or message data", async (t) => {
  const { cookie } = await login(t);
  const { data } = await call(cookie, "POST", { seat: 12, minutes: 90 });
  const { active } = data;
  const url = "/api/verify/" + active.id;
  const response = await call(null, "GET", null, url);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.match(response.headers.get("x-robots-tag"), /noindex/);
  assert.deepEqual(response.data, { now: response.data.now, receipt: active });
  for (const marker of [active.id.slice(0, 8), data.seats[0].visit, "not-a-uuid"]) {
    assert.equal((await call(null, "GET", null, "/api/verify/" + marker)).status, 404);
  }
  assert.equal((await call(cookie, "DELETE", { id: active.id }, url)).status, 405);
  const { data: exit } = await call(cookie, "DELETE", { id: active.id });
  assert.deepEqual((await call(null, "GET", null, url)).data.receipt, { ...active, leftAt: exit.now });
});

test("HTTP: legacy OBS URLs redirect to the unindexed streamer views without dropping query parameters", async () => {
  for (const [legacy, target] of [
    ["/streamer", "/live"],
    ["/streamer/seats", "/live/seats"],
    ["/seats", "/live/seats"],
  ]) {
    for (const suffix of ["", "/"]) {
      const query = "?source=obs&layout=16%3A9";
      const result = await fetch(new URL(legacy + suffix + query, origin), { redirect: "manual" });
      assert.equal(result.status, 308);
      assert.equal(new URL(result.headers.get("location"), origin).href, origin + target + query);
    }
    const page = await fetch(new URL(target, origin), { redirect: "error" });
    assert.equal(page.status, 200);
    assert.match(page.headers.get("x-robots-tag") ?? "", /noindex/);
    assert.equal(page.headers.get("set-cookie"), null);
  }
});

test("HTTP: delegate pages to Next with a fresh script nonce and keep backend routes separate", async () => {
  assert.deepEqual((await call(null, "GET", null, "/healthz")).data, { ok: true });
  const policies = new Set();
  for (let i = 0; i < 2; i++) {
    const page = await fetch(new URL("/", origin));
    const policy = page.headers.get("content-security-policy");
    assert.match(policy, /script-src 'self' 'nonce-/);
    assert.doesNotMatch(policy, /unsafe-eval/);
    policies.add(policy);
    assert.equal(await page.text(), "Next frontend");
  }
  assert.equal(policies.size, 2);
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

test(
  "WebSocket: extensions reschedule automatic expiry and keep the public visit",
  { timeout: 5000 },
  async (t) => {
    const { cookie } = await login(t);
    const feed = listen(t);
    await feed();
    const start = Date.UTC(2035, 0, 1, 3); // Keep this test clear of the midnight broadcast.
    // Move the scheduled expiry forward without sleeping for thirty minutes.
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
    const { data } = await call(cookie, "POST", { seat: 8, minutes: 30 });
    assert.equal((await feed()).seats[0].seat, 8);
    const update = { id: data.active.id, message: "복습 중" };
    assert.equal((await call(cookie, "POST", update, "/api/status")).status, 200);
    assert.equal((await feed()).seats[0].status, update.message);
    t.mock.timers.tick(29 * 60 * 1000);
    const patch = { id: data.active.id, expectedEndsAt: data.active.endsAt, minutes: 30 };
    const next = await call(cookie, "PATCH", patch);
    assert.equal(next.status, 200);
    const { endsAt } = next.data.active;
    assert.equal(endsAt, start + 60 * 60_000);
    assert.deepEqual((await feed()).seats, [{ ...data.seats[0], endsAt, status: update.message }]);
    t.mock.timers.tick(60_000);
    assert.deepEqual((await call(cookie)).data.active, next.data.active);
    t.mock.timers.tick(30 * 60_000);
    const empty = await feed();
    assert.deepEqual(empty.seats, []);
    assert.equal(empty.now, endsAt);
    assert.equal((await call(cookie, "PATCH", { ...patch, expectedEndsAt: endsAt })).status, 409);
    assert.equal((await call(cookie)).data.active, null);
    assert.equal((await call(cookie, "POST", update, "/api/status")).status, 409);
    // Return to a consistent wall clock for cleanup and following tests.
    t.mock.timers.reset();
    await call(cookie, "DELETE", { id: data.active.id });
  },
);

test("WebSocket: server shutdown also closes upgraded connections", { timeout: 5000 }, async () => {
  const app = createRoomServer({ databasePath: ":memory:" });
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  const host = "127.0.0.1:" + app.address().port;
  const socket = new WebSocket("ws://" + host + "/api/ws", { origin: "http://" + host });
  await once(socket, "message");
  const done = Promise.all([once(socket, "close"), once(app, "close")]);
  app.close();
  assert.equal((await done)[0][0], 1001);
});

test("HTTP: version is public, uncached and read-only", async () => {
  const { status, data, headers } = await call(null, "GET", null, "/api/version");
  assert.equal(status, 200);
  assert.deepEqual(data, { version: "test-release" });
  assert.equal(headers.has("set-cookie"), false);
  assert.equal((await call(null, "POST", { version: "other" }, "/api/version")).status, 405);
});

test("HTTP: only the owner can extend, and racing confirmations apply once", async (t) => {
  const { cookie } = await login(t);
  const other = await login(t);
  const { data } = await call(cookie, "POST", { seat: 5, minutes: 30 });
  const body = { id: data.active.id, minutes: 30, expectedEndsAt: data.active.endsAt };
  assert.equal((await call(null, "PATCH", body)).status, 401);
  assert.equal((await call(other.cookie, "PATCH", body)).status, 409);
  assert.equal(
    (await call(cookie, "PATCH", body, "/api/room", { origin: "https://other.example" })).status,
    403,
  );
  for (const invalid of [
    { expectedEndsAt: undefined },
    { minutes: 90 },
    { minutes: -30 },
    { minutes: "30" },
    { id: data.seats[0].visit },
  ]) {
    assert.equal((await call(cookie, "PATCH", { ...body, ...invalid })).status, 400);
  }
  const responses = await Promise.all([call(cookie, "PATCH", body), call(cookie, "PATCH", body)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const verified = await call(null, "GET", null, "/api/verify/" + body.id);
  assert.deepEqual(verified.data.receipt, {
    ...data.active,
    minutes: 60,
    endsAt: body.expectedEndsAt + 30 * 60_000,
    extendedMinutes: 30,
    extensionCount: 1,
  });
});

test(
  "WebSocket: midnight updates daily attendance without changing an overnight seat",
  { timeout: 5000 },
  async (t) => {
    const midnight = Date.UTC(2040, 11, 31, 15);
    const { cookie } = await login(t);
    const other = await login(t);
    const feed = listen(t, null, "/api/ws?public=1");
    await feed();
    t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: midnight - 60_000 });
    const { data: visit } = await call(cookie, "POST", { seat: 1, minutes: 30 });
    assert.equal((await feed()).todayUsers, 1);
    await call(cookie, "DELETE", { id: visit.active.id });
    assert.equal((await feed()).todayUsers, 1);
    const { data: overnight } = await call(other.cookie, "POST", { seat: 2, minutes: 30 });
    assert.equal((await feed()).todayUsers, 2);
    t.mock.timers.tick(60_000);
    assert.deepEqual(await feed(), { type: "room", now: midnight, todayUsers: 1, seats: overnight.seats });
    t.mock.timers.tick(29 * 60_000);
    assert.deepEqual(await feed(), {
      type: "room",
      now: overnight.active.endsAt,
      todayUsers: 1,
      seats: [],
    });
    t.mock.timers.tick(24 * 3600000 - 29 * 60_000);
    assert.deepEqual(await feed(), {
      type: "room",
      now: midnight + 24 * 3600000,
      todayUsers: 0,
      seats: [],
    });
    t.mock.timers.reset();
  },
);

test(
  "timer: source links only read one clock; writes require the matching owner and revision",
  { timeout: 5000 },
  async (t) => {
    const key = "a".repeat(64);
    const send = (body, secret = key, extra = {}) =>
      call(null, "POST", body, "/api/timer", {
        authorization: "Bearer " + secret,
        ...extra,
      });
    const lookup = () => call(null, "GET", null, "/api/timer", { authorization: "Bearer " + key });
    assert.equal((await call(null, "GET", null, "/api/timer")).status, 401);
    assert.deepEqual((await lookup()).data, { snapshot: null });
    const { data: first, headers } = await send({ action: "open" });
    assert.equal((await lookup()).data.snapshot.source, first.source);
    assert.match(first.source, /^[0-9a-f]{48}$/);
    assert.equal(headers.get("set-cookie"), null);
    assert.equal(first.revision, 0);
    assert.equal(first.state.deadline, null);
    const { data: other } = await send({ action: "open" }, "b".repeat(64));
    assert.notEqual(first.source, other.source);
    const path = "/api/timer?source=" + first.source;
    const feed = listen(t, null, "/api/ws?timer=" + first.source);
    const initial = await feed();
    assert.deepEqual(initial, { ...first, now: initial.now });
    assert.deepEqual(Object.keys(initial).sort(), ["now", "revision", "source", "state"]);
    const start = { action: "start", source: first.source, revision: 0 };
    assert.equal((await call(null, "POST", start, path)).status, 403);
    assert.equal((await send(start, first.source)).status, 401);
    assert.equal((await send(start, "b".repeat(64))).status, 403);
    assert.equal((await send(start, key, { origin: "https://other.example" })).status, 403);
    assert.equal(
      (await send({ ...start, action: "configure", durations: { focus: 0, short: 10 } })).status,
      400,
    );
    assert.equal(
      (
        await send({
          ...start,
          action: "configure",
          durations: { focus: 5, short: 10 },
          firstFocusSeconds: 0,
        })
      ).status,
      400,
    );
    assert.equal((await call(null, "GET", null, "/api/timer?source=bad")).status, 404);
    const guest = await login(t);
    await call(guest.cookie, "POST", { seat: 22, minutes: 30 });
    await send({ ...start, source: other.source }, "b".repeat(64));
    const results = await Promise.all([send(start), send(start)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const running = results.find((r) => r.status === 200).data;
    assert.equal(running.state.deadline, running.now + 25 * 60_000);
    assert.deepEqual(await feed(), running);
    assert.equal((await send({ action: "open" })).data.state.deadline, running.state.deadline);
    const read = await call(null, "GET", null, path);
    assert.equal(read.headers.get("set-cookie"), null);
    const { started, ...persisted } = running;
    assert.equal(started, true);
    assert.deepEqual(read.data, { ...persisted, now: read.data.now });
    assert.equal((await lookup()).data.snapshot.started, undefined);
    const paused = await send({ ...start, revision: 1, action: "pause" });
    assert.equal(paused.data.state.deadline, null);
    assert.deepEqual(await feed(), paused.data);
    const skipped = await send({ ...start, revision: 2, action: "skip" });
    assert.equal(skipped.data.skipped, true);
    assert.deepEqual(await feed(), skipped.data);
    assert.equal((await call(null, "GET", null, path)).data.skipped, undefined);
    assert.equal((await lookup()).data.snapshot.skipped, undefined);
  },
);

test("mode changes require the owner and current revision, without publishing breaks on the seat map", async (t) => {
  const { cookie } = await login(t);
  const other = await login(t);
  const {
    data: { active, seats },
  } = await call(cookie, "POST", { seat: 15, minutes: 60 });
  const change = { id: active.id, mode: "rest", expectedRevision: 0 };
  assert.equal((await call(other.cookie, "PATCH", change)).status, 409);
  for (const invalid of [
    { mode: "skip" },
    { expectedRevision: null },
    { minutes: 30, expectedEndsAt: active.endsAt },
  ]) {
    assert.equal((await call(cookie, "PATCH", { ...change, ...invalid })).status, 400);
  }
  const responses = await Promise.all([call(cookie, "PATCH", change), call(cookie, "PATCH", change)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const { data } = responses.find((r) => r.status === 200);
  assert.equal(data.active.restStartedAt, data.now);
  assert.equal(data.active.endsAt, active.endsAt);
  assert.deepEqual((await call(null, "GET", null, "/api/seats")).data.seats, seats);
  const end = await call(cookie, "DELETE", { id: active.id });
  assert.equal(end.data.checkedOut.restMs, end.data.now - data.now);
  assert.equal((await call(cookie, "GET", null, "/api/history")).data.totalMs, data.now - active.startedAt);
});

test("HTTP: rankings are read-only and accept only known periods", async (t) => {
  const { cookie } = await login(t);
  const path = "/api/rankings";
  const initial = await call(cookie, "GET", null, path);
  assert.equal(initial.data.period, "weekly");
  assert.deepEqual(initial.data.me, { seconds: 0, rank: null, gap: null });
  assert.equal((await call(cookie, "GET", null, path + "?period=all")).status, 400);
  for (const method of ["POST", "PATCH", "DELETE"]) {
    const response = await call(cookie, method, { participating: false }, path);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET");
  }
});
