import { test, expect } from "@playwright/test";

test("seat-first admission keeps both choices on back, and only prints on final confirmation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const posts = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/room")) posts.push(req.postDataJSON());
  });
  await page.goto("/");
  await click("좌석 현황");
  await expect(page.getByRole("button", { name: "시간 선택" })).toBeDisabled();
  const seat = page.locator(".desk").nth(11);
  await seat.click();
  await click("시간 선택");
  await click("3시간");
  await expect(page.locator(".confirm-panel")).toContainText("12번");
  await click("이전");
  await expect(page.getByRole("button", { name: "3시간" })).toHaveAttribute("aria-pressed", "true");
  await click("이전");
  await expect(seat).toHaveAttribute("aria-pressed", "true");
  await click("시간 선택");
  await click("30분");
  expect(posts).toEqual([]);
  await click("입실하기");
  await expect(page.locator(".issuing .paper")).toContainText("12번");
  expect(posts).toEqual([{ seat: 12, minutes: 30 }]);
  await click("확인");
  await click("스터디 티켓");
  await expect(page.locator(".ticket-dialog")).not.toHaveClass(/issuing/);
  await page.keyboard.press("Escape");
  await click("퇴실하기");
  await page.locator("dialog").getByText("퇴실하기").click();
  await expect(page.locator(".paper")).toContainText("오늘의 공부");
  await click("확인");
  await expect(page.locator(".kiosk-home")).toBeVisible();
});

test("a seat taken during confirmation sends the guest back to the live map with the duration intact", async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { Origin: baseURL };
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  await request.get("/api/room");
  await page.goto("/");
  await click("입실하기");
  await click("2시간");
  await page.locator(".desk").nth(10).click();
  await click("선택 완료");
  const result = await request.post("/api/room", { headers, data: { seat: 11, minutes: 60 } });
  expect(result.ok()).toBe(true);
  const { active } = await result.json();
  try {
    await expect(page.locator(".desk.taken").filter({ hasText: "11" })).toBeVisible();
    await expect(page.locator(".seat-actions")).toContainText("2시간");
    await expect(page.getByRole("button", { name: "선택 완료" })).toBeDisabled();
    await page.locator(".desk").nth(9).click();
    await click("선택 완료");
    await expect(page.locator(".confirm-panel")).toContainText("10번");
    await page.getByRole("link", { name: /스터디카페 홈/ }).click();
    await expect(page.locator(".kiosk-home")).toBeVisible();
  } finally {
    await request.delete("/api/room", { headers, data: { id: active.id } });
  }
});

test("a full room stays viewable and a newly opened seat is usable on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const now = Date.now() + 1000;
  const seats = Array.from({ length: 24 }, (_, index) => ({
    seat: index + 1,
    visit: String(index),
    endsAt: now + 3600000,
    status: "집중 중",
  }));
  const snapshot = { type: "room", now, seats, todayUsers: 1234 };
  let socket;
  await page.routeWebSocket(/\/api\/ws$/, (ws) => {
    socket = ws;
    ws.send(JSON.stringify(snapshot));
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "현재 만석" })).toBeDisabled();
  await page.getByRole("button", { name: "좌석 현황" }).click();
  await expect(page.locator(".desk.taken")).toHaveCount(24);
  await expect(page.locator(".seat-actions .primary")).toBeDisabled();
  socket.send(JSON.stringify({ ...snapshot, seats: seats.slice(0, 23), now: now + 1000 }));
  await page.getByRole("button", { name: "24번 좌석", exact: true }).click();
  await expect(page.locator(".seat-actions .primary")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".seat-actions .primary")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
