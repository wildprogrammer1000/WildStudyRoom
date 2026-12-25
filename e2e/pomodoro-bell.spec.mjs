import { test, expect } from "@playwright/test";

test.use({ launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });

test("the popup restores the bell after an automatic update, silently until the next phase", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    window.rings = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      window.rings++;
      return start.apply(this, args);
    };
  });
  const rings = () => page.evaluate(() => window.rings);
  const bell = page.getByRole("button", { name: "구간 전환 알림음" });
  await page.goto("/live/pomodoro");
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  await page.mouse.move(20, 20);
  await bell.click();
  await expect(bell).toHaveAttribute("aria-pressed", "true");
  expect(await rings()).toBe(1);
  await page.locator(".pom-start").click();
  await expect(page.locator(".pom-start")).toHaveText("일시정지");

  await page.route("**/api/version", route => route.fulfill({ json: { version: "new-release" } }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("dialog", { name: "업데이트 안내" })).toBeVisible();
  await page.unroute("**/api/version");
  const reload = page.waitForEvent("load");
  await page.clock.fastForward(30000);
  await reload;
  await expect(bell).toHaveAttribute("aria-pressed", "true");
  await expect(bell).toHaveAttribute("title", "알림음 끄기");
  await expect(page.locator(".pom-start")).toHaveText("일시정지");
  expect(await rings()).toBe(0);

  // Advance the local clock without triggering an unrelated server re-sync.
  await page.clock.setFixedTime((await page.evaluate(() => Date.now())) + 1501000);
  await expect(page.getByRole("timer")).toHaveAccessibleName(/휴식 시간/);
  expect(await rings()).toBe(1);
  await page.mouse.move(40, 40);
  await bell.click();
  await page.reload();
  await expect(bell).toHaveAttribute("aria-pressed", "false");
  expect(await rings()).toBe(0);
});
