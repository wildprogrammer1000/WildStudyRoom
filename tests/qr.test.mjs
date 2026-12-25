import { test } from "node:test";
import assert from "node:assert/strict";
import { ticketData, verificationUrl } from "../src/save-receipt.ts";

const start = Date.parse("2026-12-31T14:50:00Z");
const receipt = {
  id: "77a4b6f2-04e5-4fd0-8c42-77c2528df90a",
  seat: 6,
  minutes: 60,
  extendedMinutes: 0,
  extensionCount: 0,
  startedAt: start,
  endsAt: start + 3600000,
  leftAt: null,
};
test("QR uses the full record ID, distinct from the short receipt number, with no guest data", () => {
  const origin = "https://study.example";
  const url = verificationUrl(receipt.id, origin);
  assert.equal(url, origin + "/verify/" + receipt.id);
  const { ticket } = ticketData(receipt, start);
  assert.equal(ticket, "77A4B6F2");
  assert.notEqual(verificationUrl(ticket, origin), url);
  assert.notEqual(verificationUrl(receipt.id.slice(0, -1) + "b", origin), url);
});
test("receipt reflects scheduled and actual exit across midnight without changing its identity", () => {
  const active = ticketData(receipt, start);
  assert.equal(Object.fromEntries(active.fields)["퇴실 예정"], "다음 날 00:50");
  const earlyEnd = start + 15 * 60000;
  const early = ticketData({ ...receipt, leftAt: earlyEnd }, earlyEnd);
  assert.equal(early.ticket, active.ticket);
  assert.equal(Object.fromEntries(early.fields)["퇴실 시간"], "다음 날 00:05");
  assert.equal(Object.fromEntries(early.fields)["공부 시간"], "15분");
  const expired = ticketData(receipt, receipt.endsAt);
  assert.equal(Object.fromEntries(expired.fields)["공부 시간"], "1시간");
});

test("completed study summaries use actual times and never invent breaks for legacy receipts", () => {
  const tracked = {
    ...receipt,
    restMs: 5 * 60000,
    restStartedAt: start + 25 * 60000,
    leftAt: start + 30 * 60000,
  };
  const summary = ticketData(tracked, receipt.endsAt).summary;
  assert.equal(summary.total, "00:30:00");
  assert.deepEqual(
    summary.rows.map((r) => [r.time, r.percent]),
    [
      ["00:20:00", 67],
      ["00:10:00", 33],
    ],
  );
  assert.equal(ticketData(receipt, receipt.endsAt).summary, null);
  assert.equal(ticketData({ ...receipt, restMs: 0 }, start).summary.empty, true);
  for (const [ms, expected] of [
    [0, [100, 0]],
    [3600000, [0, 100]],
  ]) {
    const data = ticketData({ ...receipt, restMs: ms }, receipt.endsAt);
    assert.deepEqual(
      data.summary.rows.map((r) => r.percent),
      expected,
    );
  }
  const zero = ticketData({ ...receipt, restMs: 0, leftAt: start }, start).summary;
  assert.equal(zero.empty, true);
  assert.deepEqual(
    zero.rows.map((r) => r.percent),
    [0, 0],
  );
});

test("live tickets advance only the current mode and stop at the scheduled end", () => {
  const live = { ...receipt, restMs: 0, restStartedAt: start + 2750 };
  const times = (ticket, ms) => ticketData(ticket, start + ms).summary.rows.map((row) => row.time);
  assert.deepEqual(times(live, 3200), ["00:00:02", "00:00:01"]);
  assert.deepEqual(times(live, 4800), ["00:00:02", "00:00:02"]);
  const resumed = { ...live, restMs: 1750, restStartedAt: null };
  assert.deepEqual(times(resumed, 5100), ["00:00:04", "00:00:01"]);
  assert.deepEqual(times(resumed, 6950), ["00:00:05", "00:00:01"]);
  assert.deepEqual(times(resumed, 3601000), times(resumed, 3600000));
  assert.equal(ticketData(live, start + 11000).summary.rows[0].percent, 25);
});
