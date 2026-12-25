import { checkIn } from "./admission.mjs";
import { test, expect } from "@playwright/test";

test("a guest can publish, edit and clear their seat bubble live on mobile and the broadcast board", async ({
  page,
  browser,
}) => {
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const board = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const seat = 19;
  const desk = (view) => view.locator(".desk").nth(seat - 1);
  const views = [page, visitor, board];
  const frames = [];
  board.on("websocket", (socket) => {
    socket.on("framereceived", ({ payload }) => {
      const { seats } = JSON.parse(payload);
      frames.push(seats.find((info) => info.seat === seat));
    });
  });
  const input = page.getByRole("textbox", { name: "공부 상태 메시지" });
  const save = page.getByRole("button", { name: "저장하기", exact: true });
  async function publish(message) {
    await input.fill(message);
    await save.click();
    await expect(input).toHaveCount(0);
    await expect.poll(() => frames.at(-1)?.status).toBe(message);
    for (const view of views) {
      const bubble = desk(view).locator(".seat-status");
      await expect(bubble).toBeVisible();
      await expect(bubble).toHaveText(message);
      await expect(desk(view).locator("time")).toBeVisible();
    }
  }

  try {
    await Promise.all([page.goto("/"), visitor.goto("/"), board.goto("/live/seats")]);
    await visitor.getByRole("button", { name: "좌석 현황" }).click();
    await checkIn(page, seat);
    await page.getByRole("button", { name: "확인", exact: true }).click();
    await expect.poll(() => frames.at(-1)?.seat).toBe(seat);
    await page.getByRole("button", { name: "상태메시지 설정", exact: true }).click();
    await input.fill("가".repeat(13));
    await expect(save).toBeDisabled();
    const status = "오늘은공부에만집중하는날";
    await publish(status);
    await desk(page).click();
    await expect(input).toHaveValue(status);
    await publish("잠깐 휴식 ☕");
    await desk(page).click();
    await page.getByRole("button", { name: "상태 삭제" }).click();
    await expect.poll(() => frames.at(-1)?.status).toBeUndefined();
    expect(frames.at(-1)?.seat).toBe(seat);
    for (const view of views) await expect(desk(view).locator(".seat-status")).toHaveCount(0);

    await desk(page).click();
    await publish("다시 집중!");
    await page.getByRole("button", { name: "퇴실하기", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "퇴실하기" }).click();
    await expect.poll(() => frames.at(-1)).toBeUndefined();
    await expect(desk(visitor)).toBeEnabled();
    await expect(desk(board).locator(".seat-status")).toHaveCount(0);
  } finally {
    await Promise.all([visitor.close(), board.close()]);
  }
});

test("dense broadcasts fit the frame and the operator can exclude public messages", async ({ page }) => {
  const now = Date.now();
  const snapshot = {
    type: "room",
    todayUsers: 1234,
    now,
    seats: Array.from({ length: 24 }, (_, i) => ({
      seat: i + 1,
      visit: String(i),
      endsAt: now + 3600000,
      status: "오늘은공부에만집중하는날",
    })),
  };
  await page.route("**/api/seats", (route) => route.fulfill({ json: snapshot }));
  await page.routeWebSocket(/\/api\/ws\?public=1$/, (socket) => socket.send(JSON.stringify(snapshot)));
  for (const [url, width, height] of [
    ["/live/seats", 1280, 720],
    ["/live/seats", 800, 800],
    ["/live/seats", 390, 844],
    ["/live", 1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(url);
    await expect(page.locator(".seat-status")).toHaveCount(24);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator(".attendance strong")).toHaveText(["1,234명", "24명"]);
    await expect(page.locator(".attendance")).toBeInViewport({ ratio: 1 });
    const fits = await page.locator(".desk").evaluateAll((desks) =>
      desks.every((desk) => {
        const box = (selector) => desk.querySelector(selector).getBoundingClientRect();
        const bubble = box(".seat-status");
        const time = box("time");
        const cat = box(".cat");
        return (
          bubble.height > 6 &&
          time.height > 6 &&
          bubble.bottom < time.top &&
          time.bottom <= cat.top &&
          cat.bottom <= innerHeight &&
          bubble.top >= desk.getBoundingClientRect().top - 1
        );
      }),
    );
    expect(fits, url + " at " + width).toBe(true);
  }
  await page.getByRole("button", { name: "좌석표 팝업" }).click();
  await page.getByRole("checkbox", { name: /공부 상태 표시/ }).uncheck();
  await expect(page.locator(".seat-status")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "좌석표만 보기" }).click();
  await expect(page).toHaveURL(/\/live\/seats\?status=off$/);
  await expect(page.locator(".desk.taken")).toHaveCount(24);
  await expect(page.locator(".seat-status")).toHaveCount(0);
});
