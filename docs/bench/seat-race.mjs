// Run with "node docs/bench/seat-race.mjs" from the repository root.
// Both clients and server are local. Never connect to a running study room.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { createRoomServer } from "../../server/http.ts";

const clients = 24, warmup = 5, rounds = 30;
const dir = mkdtempSync(join(tmpdir(), "study-bench-"));
const server = createRoomServer({ databasePath: join(dir, "room.sqlite") });
let board;

async function measure() {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const host = "127.0.0.1:" + server.address().port;
  const origin = "http://" + host;
  const url = origin + "/api/room";
  const cookies = await Promise.all(Array.from({ length: clients }, async () => {
    const res = await fetch(url);
    assert.equal(res.status, 200);
    await res.json();
    return res.headers.get("set-cookie").split(";")[0];
  }));
  assert.equal(new Set(cookies).size, clients);

  async function request(cookie, method, body) {
    const res = await fetch(url, {
      method, headers: { origin, cookie, "content-type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    return { cookie, status: res.status, data: await res.json() };
  }
  async function snapshot() {
    const [bytes] = await once(board, "message", { signal: AbortSignal.timeout(5000) });
    const received = performance.now();
    const state = JSON.parse(bytes);
    assert.equal(state.type, "room");
    return { received, seats: state.seats.map(s => s.seat) };
  }

  board = new WebSocket("ws://" + host + "/api/ws?public=1", { origin });
  assert.deepEqual((await snapshot()).seats, []);
  const samples = [];
  for (let i = 0; i < warmup + rounds; i++) {
    const entered = snapshot();
    const start = performance.now();
    const requests = cookies.map(cookie => request(cookie, "POST", { seat: 11, minutes: 30 }));
    const [update, results] = await Promise.all([entered, Promise.all(requests).then(replies => ({
      replies, finished: performance.now(),
    }))]);
    const winners = results.replies.filter(r => r.status === 200);
    const conflicts = results.replies.filter(r => r.status === 409);
    assert.equal(winners.length, 1);
    assert.equal(conflicts.length, clients - 1);
    assert.deepEqual(update.seats, [11]);
    const [winner] = winners;
    assert.equal(winner.data.active.seat, 11);
    const [empty, checkout] = await Promise.all([
      snapshot(), request(winner.cookie, "DELETE", { id: winner.data.active.id }),
    ]);
    assert.equal(checkout.status, 200);
    assert.deepEqual(empty.seats, []);
    if (i >= warmup) samples.push({
      success: winners.length, conflicts: conflicts.length,
      boardMs: +(update.received - start).toFixed(3),
      batchMs: +(results.finished - start).toFixed(3),
    });
  }
  function percentiles(field) {
    const times = samples.map(s => s[field]).sort((a, b) => a - b);
    const at = p => times[Math.ceil(p * times.length) - 1];
    return { p50: at(0.5), p95: at(0.95) };
  }
  console.log(JSON.stringify({
    node: process.version, os: process.platform, arch: process.arch, clients, warmup, rounds,
    boardMs: percentiles("boardMs"), batchMs: percentiles("batchMs"), samples,
  }, null, 2));
}

try {
  await measure();
} finally {
  board?.terminate();
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
  rmSync(dir, { recursive: true, force: true });
}
