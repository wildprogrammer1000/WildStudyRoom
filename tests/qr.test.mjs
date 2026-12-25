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
