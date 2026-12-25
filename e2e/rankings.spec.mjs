import { test, expect } from "@playwright/test";

test("all guests are automatically ranked and the dialog has no participation switch", async ({
  page, request, baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const open = page.getByRole("button", { name: "랭킹", exact: true });
  const dialog = page.getByRole("dialog", { name: "공부 랭킹" });
  const standings = async () => (await request.get("/api/rankings")).json();
  const before = await standings();
  const headers = { Origin: baseURL };
  const menu = page.getByRole("button", { name: "메뉴 열기" });
  await expect(menu).toBeVisible();
  const entered = await page.request.post("/api/room", { headers, data: { seat: 15, minutes: 60 } });
  expect(entered.ok()).toBe(true);
  const { active, guest } = await entered.json();
  try {
    await page.reload();
    await expect.poll(async () => (await standings()).count).toBe(before.count + 1);
    const observer = await standings();
    expect(observer.entries).toContainEqual({
      rank: expect.any(Number), guest, mine: false, seconds: expect.any(Number),
    });
    await menu.click();
    await open.click();
    await expect(dialog.getByRole("button", { name: "주간" })).toHaveAttribute("aria-pressed", "true");
    await expect(dialog).toContainText("TOP 20");
    await expect(dialog).not.toContainText("한국 시간 기준 · 휴식 제외 · 1분마다 갱신");
    const title = await dialog.getByRole("heading", { name: "공부 랭킹" }).boundingBox();
    const timer = await dialog.getByRole("timer").boundingBox();
    expect(timer.x).toBeGreaterThan(title.x + title.width);
    expect(timer.y).toBeLessThan(title.y + title.height);
    await expect(dialog.getByRole("switch")).toHaveCount(0);
    await dialog.getByRole("button", { name: "일간" }).click();
    await expect(dialog).toContainText("TOP 10");
    await expect(dialog.getByRole("img", { name: "1위" }).first()).toBeVisible();
    await expect(dialog.locator(".rank-mine")).toContainText(`사용자 ${guest}`);
    await expect(dialog.locator(".rank-mine")).toContainText("나");
    await dialog.getByRole("button", { name: "월간" }).click();
    await expect(dialog).toContainText("TOP 30");
    await expect(dialog).toContainText(/내 순위 · \d+위/);
    await expect(dialog.locator(".rank-summary strong")).not.toHaveText("00:00:00");
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  } finally {
    await page.request.delete("/api/room", { headers, data: { id: active.id } });
  }
});

test("ranking refreshes on the minute and on return, with my rank pinned outside the list", async ({ page }) => {
  await page.clock.install();
  let reads = 0;
  await page.route("**/api/rankings?*", async (route) => {
    reads++;
    await route.fulfill({ json: {
      now: 1000 + (reads - 1) * 60000, start: 0, end: 604800000, period: "weekly", count: 21,
      entries: Array.from({ length: 20 }, (_, i) => ({
        guest: String(3210 + i), seconds: 4800 - i * 120, rank: i + 1, mine: false,
      })),
      me: { rank: 21, gap: 240 - reads, seconds: 2280 + reads },
    } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "랭킹" }).click();
  const summary = page.locator(".rank-summary");
  await expect(summary).toContainText("내 순위 · 21위");
  await expect(summary).toContainText("3분 59초 차이");
  await expect(page.locator(".rank-list li")).toHaveCount(20);
  await page.locator(".rank-list li").last().scrollIntoViewIfNeeded();
  await expect(summary).toBeInViewport({ ratio: 1 });
  const timer = page.getByRole("dialog").getByRole("timer");
  await expect(timer).toHaveText("6일 23:59:59 후 마감");
  await page.clock.fastForward(58000);
  await expect(timer).toHaveText("6일 23:59:01 후 마감");
  await page.clock.fastForward(2000);
  await expect(summary).toContainText("3분 58초 차이");
  await expect(timer).toHaveText("6일 23:58:59 후 마감");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(summary).toContainText("3분 57초 차이");
  await page.keyboard.press("Escape");
  await page.clock.fastForward(60000);
  expect(reads).toBe(3);
});

test("the closing timer follows the selected period and refreshes at KST midnight", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 320, height: 568 });
  const midnight = Date.parse("2026-06-02T00:00:00+09:00");
  const day = 86400000;
  let dailyReads = 0;
  await page.route("**/api/rankings?*", async (route) => {
    const period = new URL(route.request().url()).searchParams.get("period");
    const rolledOver = period === "daily" && ++dailyReads > 1;
    const start = rolledOver ? midnight : midnight - day;
    const days = { daily: 1, weekly: 7, monthly: 30 }[period];
    await route.fulfill({ json: {
      period, start, end: start + days * day, now: rolledOver ? midnight : midnight - 3000,
      count: 0, entries: [], me: { rank: null, gap: null, seconds: 0 },
    } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "메뉴 열기" }).click();
  await page.getByRole("button", { name: "랭킹" }).click();
  const dialog = page.getByRole("dialog", { name: "공부 랭킹" });
  const timer = dialog.getByRole("timer");
  await expect(timer).toHaveText("6일 00:00:03 후 마감");
  await dialog.getByRole("button", { name: "월간" }).click();
  await expect(timer).toHaveText("29일 00:00:03 후 마감");
  const title = await dialog.getByRole("heading").boundingBox();
  expect((await timer.boundingBox()).y).toBeLessThan(title.y + title.height);
  await dialog.getByRole("button", { name: "일간" }).click();
  await expect(timer).toHaveText("00:00:03 후 마감");
  await page.clock.fastForward(3000);
  await expect(dialog).toContainText("2026.06.02");
  await expect(timer).toHaveText("1일 00:00:00 후 마감");
});
