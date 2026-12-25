import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { createRoomServer } from "../server/http.ts";

const credentials = { username: "admin", password: "password" };
const newPassword = "Test-123";

async function setup(t, publicOrigin) {
  const dir = mkdtempSync(join(tmpdir(), "wild-operations-"));
  const databasePath = join(dir, "test.sqlite");
  let server, url;
  const close = async () => {
    const done = once(server, "close");
    server.close();
    await done;
  };
  async function open() {
    server = createRoomServer({ databasePath, publicOrigin });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = "http://127.0.0.1:" + server.address().port;
  }
  await open();
  t.after(async () => {
    await close();
    rmSync(dir, { recursive: true });
  });
  async function call(path, cookie, data, method = data ? "POST" : "GET", origin = publicOrigin ?? url) {
    const res = await fetch(url + "/api/" + path, {
      method,
      headers: { origin, ...(cookie && { cookie }), "content-type": "application/json" },
      body: data && JSON.stringify(data),
    });
    const raw = res.headers.get("set-cookie");
    if (raw?.includes("study_admin=")) assert.match(raw, /HttpOnly; SameSite=Strict/);
    return { status: res.status, data: await res.json(), raw, cookie: raw?.split(";")[0] };
  }
  async function activate() {
    const first = await call("admin/login", null, credentials);
    assert.equal(first.data.mustChange, true);
    const result = await call("admin/password", first.cookie, { password: "password", newPassword });
    assert.equal(result.status, 200);
    return result.cookie;
  }
  return {
    call,
    activate,
    databasePath,
    restart: async () => {
      await close();
      await open();
    },
  };
}

test("admin seed is restricted, sessions rotate on password changes and credentials survive restart", async (t) => {
  const { call, restart } = await setup(t);
  for (const path of ["users", "overview", "notices", "inquiries"]) {
    assert.equal((await call("admin/" + path)).status, 401);
  }
  assert.equal(
    (await call("admin/login", null, credentials, "POST", "https://unrelated.example")).status,
    403,
  );
  assert.equal((await call("admin/login", null, { ...credentials, password: "wrong" })).status, 401);
  const first = await call("admin/login", null, credentials);
  assert.equal((await call("admin/users", first.cookie)).status, 403);
  assert.equal(
    (await call("admin/notices", first.cookie, { title: "제목", body: "본문", published: true })).status,
    403,
  );
  assert.equal(
    (await call("admin/password", first.cookie, { password: "password", newPassword: "Test-12" })).status,
    400,
  );
  const { cookie } = await call("admin/password", first.cookie, { password: "password", newPassword });
  assert.notEqual(first.cookie, cookie);
  assert.equal((await call("admin/overview", first.cookie)).status, 401);
  assert.equal((await call("admin/overview", cookie)).status, 200);
  assert.equal(
    (await call("admin/password", cookie, { password: "wrong", newPassword: newPassword + "-2" })).status,
    403,
  );
  const second = await call("admin/login", null, { ...credentials, password: newPassword });
  const changed = await call("admin/password", second.cookie, {
    password: newPassword,
    newPassword: newPassword + "-2",
  });
  assert.equal((await call("admin/overview", cookie)).status, 401);
  await call("admin/logout", changed.cookie, {});
  assert.equal((await call("admin/overview", changed.cookie)).status, 401);
  await restart();
  assert.equal((await call("admin/login", null, credentials)).status, 401);
  assert.equal(
    (await call("admin/login", null, { ...credentials, password: newPassword + "-2" })).status,
    200,
  );
});

test("public setup requires a server-only code and secure cookie; setup is single-use", async (t) => {
  const { call, databasePath } = await setup(t, "https://study.example");
  const db = new DatabaseSync(databasePath, { readOnly: true });
  t.after(() => db.close());
  const row = () => db.prepare("SELECT * FROM administrators").get();
  const code = row().setup_code;
  assert.ok(code && !JSON.stringify((await call("admin/session")).data).includes(code));
  assert.equal((await call("admin/login", null, credentials)).status, 403);
  const login = await call("admin/login", null, { ...credentials, code });
  assert.match(login.raw, /^__Host-study_admin=.*; Secure/);
  await call("admin/password", login.cookie, { password: "password", newPassword });
  assert.equal(row().setup_code, null);
  assert.equal((await call("admin/login", null, { ...credentials, password: newPassword })).status, 200);
});

test("registered users receive a one-use invite; nickname uniqueness and active seats are preserved", async (t) => {
  const { call, activate } = await setup(t);
  const admin = await activate();
  const {
    data: { invite },
  } = await call("admin/users", admin, { nickname: "초대User" });
  assert.ok(invite);
  assert.equal((await call("admin/users", admin, { nickname: "초대user" })).status, 409);
  const {
    data: {
      items: [user],
    },
  } = await call("admin/users?q=초대", admin);
  assert.equal(user.guest_key, undefined);
  const link = { kind: "link", token: invite };
  const device = await call("room");
  const { cookie } = await call("devices/redeem", device.cookie, link);
  assert.ok(cookie);
  assert.equal((await call("devices/redeem", device.cookie, link)).status, 410);
  const id = user.id;
  assert.equal((await call("admin/users", admin, { id, nickname: "열공123" }, "PATCH")).status, 200);
  assert.equal((await call("room", cookie)).data.nickname, "열공123");
  const {
    data: { active },
  } = await call("room", cookie, { seat: 2, minutes: 30 });
  assert.equal((await call("admin/users", admin, { id }, "DELETE")).status, 409);
  await call("room", cookie, { id: active.id }, "DELETE");
  await call("inquiries", cookie, { title: "문의", body: "내용" });
  assert.equal((await call("admin/users", admin, { id }, "DELETE")).status, 200);
  assert.equal((await call("inquiries", cookie)).data.count, 0);
  assert.equal((await call("history", cookie)).data.count, 0);
  assert.equal((await call("admin/users", admin)).data.count, 0);
});

test("private inquiries are scoped to the author and cannot be forged or edited after a reply", async (t) => {
  const { call, activate } = await setup(t);
  const admin = await activate();
  const a = (await call("room")).cookie,
    b = (await call("room")).cookie;
  const question = { title: "문의 드려요", body: "가".repeat(1000), answer: "가짜 답변" };
  assert.equal((await call("inquiries", a, { ...question, body: " " })).status, 400);
  assert.equal((await call("inquiries", a, question)).status, 200);
  const {
    data: {
      items: [item],
    },
  } = await call("inquiries", a);
  assert.equal(item.answer, "");
  assert.equal((await call("inquiries", b)).data.count, 0);
  assert.equal((await call("inquiries", b, item, "PATCH")).status, 404);
  assert.equal((await call("inquiries", b, item, "DELETE")).status, 404);
  assert.equal((await call("inquiries", a, { ...item, title: "수정" }, "PATCH")).status, 200);
  assert.equal((await call("admin/inquiries?pending=1", admin)).data.items[0].title, "수정");
  assert.equal((await call("admin/inquiries", admin, { id: item.id, answer: "답변" }, "PATCH")).status, 200);
  assert.equal((await call("admin/inquiries?pending=1", admin)).data.count, 0);
  assert.equal((await call("inquiries", a)).data.items[0].answer, "답변");
  assert.equal((await call("inquiries", a, item, "PATCH")).status, 409);
  assert.equal((await call("inquiries", a, { id: item.id }, "DELETE")).status, 200);
});

test("private notices stay private; only published announcements persist on guest and public reads", async (t) => {
  const { call, activate, restart } = await setup(t);
  const admin = await activate();
  const draft = { title: "새 소식", body: "내용", published: false };
  assert.equal((await call("admin/notices", admin, draft)).status, 200);
  assert.equal((await call("room")).data.notices, undefined);
  assert.equal((await call("seats")).data.notices, undefined);
  const {
    data: {
      items: [{ id }],
    },
  } = await call("admin/notices", admin);
  await call("admin/notices", admin, { ...draft, id, published: true }, "PATCH");
  await restart();
  assert.equal((await call("room")).data.notices[0].title, draft.title);
  assert.equal((await call("seats")).data.notices[0].body, draft.body);
  assert.equal((await call("admin/notices", admin, { id }, "DELETE")).status, 200);
  assert.equal((await call("room")).data.notices, undefined);
});
