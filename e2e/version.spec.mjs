import { test, expect } from "@playwright/test";

test("checks on visibility, defers one release and reloads without losing the seat", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const notice = page.getByRole("dialog", { name: "업데이트 안내" });
  const versionResponse = () => page.waitForResponse("**/api/version");
  const check = async () => {
    const response = versionResponse();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await response;
  };
  const first = versionResponse();
  await page.goto("/");
  const { version } = await (await first).json();
  expect(version).toBeTruthy();
  await expect(notice).toHaveCount(0);
  await page.locator(".desk").nth(6).click();
  await page.locator(".enter").click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  const room = async () => (await (await page.request.get("/api/room")).json()).active;
  const seat = await room();
  expect(seat.seat).toBe(7);
  try {
    let next = "new-build";
    await page.route("**/api/version", (route) => route.fulfill({ json: { version: next } }));
    await check();
    await expect(notice).toBeVisible();
    await notice.getByText("나중에").click();
    await check();
    await expect(notice).toHaveCount(0);
    next = "another-build";
    await check();
    await expect(notice).toBeVisible();
    await page.unroute("**/api/version");
    const refreshed = versionResponse();
    await Promise.all([
      page.waitForEvent("load"),
      notice.getByRole("button", { name: "다시 시작" }).click(),
    ]);
    expect((await (await refreshed).json()).version).toBe(version);
    await expect(notice).toHaveCount(0);
    await expect(page.getByText("퇴실하기", { exact: true })).toBeVisible();
    expect(await room()).toEqual(seat);
  } finally {
    await page.request.delete("/api/room", {
      headers: { origin: new URL(page.url()).origin },
      data: { id: seat.id },
    });
  }
});

test("periodic check recovers after failure and Escape dismisses only the update", async ({ page }) => {
  await page.clock.install();
  let offline = true;
  await page.route("**/api/version", (route) =>
    offline ? route.fulfill({ status: 503 }) : route.fulfill({ json: { version: "new-build" } }),
  );
  const first = page.waitForResponse("**/api/version");
  await page.goto("/streamer/seats");
  expect((await first).status()).toBe(503);
  const notice = page.getByRole("dialog", { name: "업데이트 안내" });
  await expect(notice).toHaveCount(0);
  offline = false;
  await page.clock.fastForward(60_000);
  await expect(notice).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(notice).toHaveCount(0);
  await expect(page).toHaveURL(/\/streamer\/seats$/);
  await page.clock.fastForward(30 * 60_000);
  await expect(notice).toBeVisible();
});
