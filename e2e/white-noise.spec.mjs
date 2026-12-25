import { expect, test } from "@playwright/test";

test("rain is opt-in, loops one selection, and follows the student to the timer", async ({ page }) => {
  // Observe the real audio graph without substituting a mock decoder or player.
  await page.addInitScript(() => {
    const connect = AudioBufferSourceNode.prototype.connect;
    AudioBufferSourceNode.prototype.connect = function (destination, ...args) {
      if (this.context instanceof AudioContext) window.rain = { source: this, level: destination };
      return connect.call(this, destination, ...args);
    };
  });
  const state = () => page.evaluate(() => window.rain?.source.context.state);
  const downloads = [];
  page.on("request", (request) => {
    if (request.url().includes("/sounds/")) downloads.push(request.url());
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await expect(page.locator(".enter")).toBeEnabled();
  const open = page.getByRole("button", { name: /^백색소음/ });
  const dialog = page.getByRole("dialog", { name: "백색소음" });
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
    expect(new URL(downloads.at(-1)).pathname).toBe("/sounds/rain-" + source + ".mp3");
    expect(await state()).toBe("running");
    // Render across the actual loop boundary without waiting a minute per sound.
    const seam = await page.evaluate(async () => {
      const { source } = window.rain;
      const { buffer, loop, loopStart, loopEnd } = source;
      const rate = buffer.sampleRate;
      const offline = new OfflineAudioContext(2, 2048, rate);
      const copy = offline.createBufferSource();
      Object.assign(copy, { buffer, loop, loopStart, loopEnd });
      copy.connect(offline.destination);
      copy.start(0, loopEnd - 1024 / rate);
      const rendered = await offline.startRendering();
      const start = Math.round(loopStart * rate);
      return [0, 1].every((ch) => {
        const data = rendered.getChannelData(ch);
        const original = buffer.getChannelData(ch);
        return (
          data.some((v) => v !== 0) &&
          data.subarray(1023).every((v, i) => Math.abs(v - original[start - 1 + i]) < 1e-6)
        );
      });
    });
    expect(seam).toBe(true);
  }
  const slider = dialog.getByRole("slider", { name: "백색소음 음량" });
  await slider.press("ArrowLeft");
  expect(await page.evaluate(() => window.rain.level.gain.value)).toBeCloseTo(0.59);
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(open).toHaveAccessibleName(/빗소리 3 재생 중/);
  await page.getByRole("link", { name: "뽀모도로 타이머" }).click();
  await expect(page).toHaveURL(/\/pomodoro$/);
  await expect.poll(state).toBe("running");
  await open.click();
  await list.getByRole("button", { name: "빗소리 3 일시정지" }).click();
  await expect.poll(state).toBe("suspended");
  await list.getByRole("button", { name: "빗소리 3 재생" }).click();
  await dialog.getByRole("button", { name: "닫기" }).click();
  await page.getByRole("link", { name: "스터디카페로" }).click();
  await expect(page.locator(".enter")).toBeEnabled();
  await expect.poll(state).toBe("running");
  await page.reload();
  await expect(page.locator(".enter")).toBeEnabled();
  expect(await state()).toBeUndefined();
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
