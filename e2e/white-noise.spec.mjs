import { expect, test } from "@playwright/test";

test("rain is opt-in, loops one selection, and follows the student to the timer", async ({ page }) => {
  const downloads = [];
  page.on("request", (request) => {
    if (request.url().includes("/sounds/")) downloads.push(request.url());
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await expect(page.locator(".enter")).toBeEnabled();
  const open = page.getByRole("button", { name: /^백색소음/ });
  const dialog = page.getByRole("dialog", { name: "백색소음" });
  const player = page.locator("audio");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await open.click();
  const list = dialog.getByRole("group", { name: "빗소리 선택" });
  await expect(list.getByRole("button")).toHaveCount(3);
  await expect(dialog.getByRole("button", { name: /이전|다음/ })).toHaveCount(0);
  expect(downloads).toEqual([]);
  for (const [name, source] of [
    ["빗소리 1", "yard"],
    ["빗소리 2", "awning"],
    ["빗소리 3", "forest"],
  ]) {
    await list.getByRole("button", { name: name + " 재생" }).click();
    await expect(list.getByRole("button", { name: name + " 일시정지" })).toBeVisible();
    await expect(player).toHaveAttribute("src", "/sounds/rain-" + source + ".mp3");
    await expect(player).toHaveJSProperty("loop", true);
    await expect(player).toHaveJSProperty("paused", false);
  }
  await player.evaluate((audio) => {
    audio.currentTime = audio.duration - 0.25;
  });
  await expect.poll(() => player.evaluate((audio) => audio.currentTime)).toBeLessThan(3);
  await expect(player).toHaveAttribute("src", "/sounds/rain-forest.mp3");
  const slider = dialog.getByRole("slider", { name: "백색소음 음량" });
  await slider.press("ArrowLeft");
  await expect(player).toHaveJSProperty("volume", 0.59);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(open).toHaveAccessibleName(/빗소리 3 재생 중/);
  await page.getByRole("link", { name: "뽀모도로 타이머" }).click();
  await expect(page).toHaveURL(/\/pomodoro$/);
  await expect(player).toHaveJSProperty("paused", false);
  await open.click();
  await list.getByRole("button", { name: "빗소리 3 일시정지" }).click();
  await expect(player).toHaveJSProperty("paused", true);
  await list.getByRole("button", { name: "빗소리 3 재생" }).click();
  await dialog.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("link", { name: "스터디카페로" }).click();
  await expect(page.locator(".enter")).toBeEnabled();
  await expect(player).toHaveJSProperty("paused", false);
  await page.reload();
  await expect(page.locator(".enter")).toBeEnabled();
  await expect(player).toHaveJSProperty("paused", true);
  await open.click();
  await expect(slider).toHaveValue("59");
});

test("a failed audio load allows retry without a reload", async ({ page }) => {
  await page.route("**/sounds/rain-yard.mp3", (route) => route.abort(), { times: 1 });
  await page.goto("/pomodoro");
  await page.getByRole("button", { name: "백색소음" }).click();
  const play = page.getByRole("button", { name: "빗소리 1 재생" });
  await play.click();
  await expect(page.locator(".noise-dialog").getByRole("alert")).toBeVisible();
  await play.click();
  await expect(page.getByRole("button", { name: "빗소리 1 일시정지" })).toBeVisible();
});
