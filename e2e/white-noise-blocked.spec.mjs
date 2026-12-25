import { expect, test } from "@playwright/test";

const playbackKey = "wild-studyroom:rain-playback";

test.use({ launchOptions: { args: ["--autoplay-policy=document-user-activation-required"] } });
test("a fresh visit waits for interaction without pretending to play", async ({ page }) => {
  await page.addInitScript((key) => {
    localStorage.setItem(key, JSON.stringify({ id: "yard", position: 12.25, playing: true }));
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (when, offset, ...args) {
      start.call(this, when, offset, ...args);
      if (this.loop) {
        window.startOffset = offset;
        console.log("rain-start:" + this.context.state);
      }
    };
  }, playbackKey);
  // Locator evaluation before source.start can itself grant a user activation in Chromium.
  const started = page.waitForEvent("console", (event) => event.text().startsWith("rain-start:"));
  await page.goto("/pomodoro");
  expect((await started).text()).toBe("rain-start:suspended");
  const button = page.locator(".noise-button");
  await expect(button).toHaveAccessibleName(/빗소리 1 재생 대기/);
  await expect(button).not.toHaveClass(/sounding/);
  await page.locator("main").click({ position: { x: 3, y: 3 } });
  await expect(button).toHaveAccessibleName(/빗소리 1 재생 중/);
  expect(await page.evaluate(() => window.startOffset)).toBe(12.25);
});
