import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { createRoomServer } from "../server/http.ts";

const directory = mkdtempSync(join(tmpdir(), "study-link-"));
const databasePath = join(directory, "room.sqlite");
const server = createRoomServer({ databasePath, publicOrigin: "https://study.example" });
let base;
before(async () => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  const closed = once(server, "close");
  server.close();
  await closed;
  rmSync(directory, { recursive: true });
});

async function call(cookie, path = "/api/room", body, method = body ? "POST" : "GET") {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(cookie && { cookie }),
      origin: "https://study.example",
      "content-type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  assert.ok(response.headers.get("cache-control")?.includes("no-store"));
  const raw = response.headers.get("set-cookie");
  if (raw)
    assert.ok(raw.startsWith("__Host-study_guest=") && raw.includes("HttpOnly") && raw.includes("Secure"));
  return { status: response.status, cookie: raw?.split(";")[0], data: await response.json() };
}
const grant = async (cookie, kind = "link") => {
  const { data, status } = await call(cookie, "/api/devices/issue", { kind });
  assert.equal(status, 200);
  assert.equal(data.expiresAt - data.now, kind === "link" ? 300000 : 365 * 86400000);
  assert.ok(/^[A-Za-z0-9_-]{43}$/.test(data.token));
  return { kind, token: data.token };
};
const redeem = (cookie, code) => call(cookie, "/api/devices/redeem", code);

test("Linked devices share a nickname without replacing an existing profile", async () => {
  const owner = await call();
  const other = await call();
  const grantCode = await grant(owner.cookie);
  await call(other.cookie, "/api/nickname", { nickname: "독서왕" });
  assert.equal((await redeem(other.cookie, grantCode)).status, 409);
  assert.equal((await call(other.cookie)).data.nickname, "독서왕");
  const linked = await redeem((await call()).cookie, grantCode);
  assert.equal(linked.status, 200);
  await call(linked.cookie, "/api/nickname", { nickname: "열공왕" });
  assert.equal((await call(owner.cookie)).data.nickname, "열공왕");
  await call(owner.cookie, "/api/nickname", { nickname: "열공왕2" });
  assert.equal((await call(linked.cookie)).data.nickname, "열공왕2");
});

test("A device gets a fresh cookie and can resume, check out, and see the same guest history", async () => {
  const owner = await call();
  const {
    data: { active },
  } = await call(owner.cookie, "/api/room", { seat: 9, minutes: 30 });
  const code = await grant(owner.cookie);
  assert.equal((await redeem(owner.cookie, code)).status, 409);
  const device = await call();
  const linked = await redeem(device.cookie, code);
  assert.equal(linked.status, 200);
  assert.ok(linked.cookie && linked.cookie !== owner.cookie && linked.cookie !== device.cookie);
  const same = await call(linked.cookie);
  assert.equal(same.data.guest, owner.data.guest);
  assert.equal(same.data.active.id, active.id);
  assert.equal((await call(linked.cookie, "/api/room", { id: active.id }, "DELETE")).status, 200);
  assert.equal((await call(owner.cookie)).data.active, null);
  for (const identity of [owner.cookie, linked.cookie]) {
    const { data } = await call(identity, "/api/history");
    assert.equal(data.items[0].id, active.id);
  }
  assert.equal((await redeem(device.cookie, code)).status, 410);
});

test("Invalid, expired, regenerated and revoked QR codes cannot authenticate", async () => {
  const owner = await call();
  const device = await call();
  const recovery = await grant(owner.cookie, "recovery");
  const next = await grant(owner.cookie, "recovery");
  const link = await grant(owner.cookie);
  assert.equal((await redeem(device.cookie, recovery)).status, 410);
  assert.equal((await redeem(device.cookie, { kind: "recovery", token: link.token })).status, 410);
  assert.equal((await redeem(device.cookie, { kind: "recovery", token: "bad" })).status, 400);
  const db = new DatabaseSync(databasePath);
  try {
    const stored = db.prepare("SELECT token_hash, owner FROM device_grants").all();
    assert.ok(stored.every((row) => row.token_hash !== next.token && row.token_hash !== link.token));
    db.prepare("UPDATE device_grants SET expires_at=0 WHERE kind='link'").run();
  } finally {
    db.close();
  }
  assert.equal((await redeem(device.cookie, link)).status, 410);
  assert.equal((await call(owner.cookie, "/api/devices/revoke", next)).status, 200);
  assert.equal((await redeem(device.cookie, next)).status, 410);
});

test("Recipient with previous or active study records is protected, and concurrent recovery is single use", async () => {
  const owner = await call();
  const recovery = await grant(owner.cookie, "recovery");
  const occupied = await call();
  const {
    data: { active },
  } = await call(occupied.cookie, "/api/room", { seat: 7, minutes: 60 });
  assert.equal((await redeem(occupied.cookie, recovery)).status, 409);
  assert.equal((await call(occupied.cookie)).data.active.id, active.id);
  await call(occupied.cookie, "/api/room", { id: active.id }, "DELETE");
  assert.equal((await redeem(occupied.cookie, recovery)).status, 409);
  const devices = await Promise.all([call(), call()]);
  const attempts = await Promise.all(devices.map((d) => redeem(d.cookie, recovery)));
  assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 410]);
  const recovered = attempts.find((a) => a.status === 200);
  assert.equal((await call(recovered.cookie)).data.guest, owner.data.guest);
});
