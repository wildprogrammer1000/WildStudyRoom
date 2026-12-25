import { test } from "node:test";
import assert from "node:assert/strict";
import { countdown, dateText, elapsed, timeText } from "../src/time.ts";

test("KST clock labels and deadlines cross midnight, including New Year", () => {
  const start = Date.parse("2026-12-31T14:59:59Z");
  assert.equal(dateText(start), "2026.12.31");
  assert.equal(dateText(start + 1000), "2027.01.01");
  assert.equal(timeText(start + 1000, start), "다음 날 00:00");
  assert.equal(countdown(1), "00:00:01");
  assert.equal(countdown(-600), "00:00:00");
  assert.equal(elapsed(5000), "1분 미만");
  assert.equal(elapsed(5400000), "1시간 30분");
});
