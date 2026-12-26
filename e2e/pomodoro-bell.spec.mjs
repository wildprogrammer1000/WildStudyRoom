import { test, expect } from "@playwright/test";

test.use({ launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] } });

test("the popup restores the bell after an automatic update, silently until the next phase", async ({ page }) => {
  await page.clock.install();
  await page.addInitScript(() => {
    window.rings = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      // A scheduled oscillator hasn't sounded yet. Count immediate tones only.
      if (args[0] <= this.context.currentTime) window.rings++;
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

  await expect.poll(rings).toBe(2);
  await page.locator(".pom-start").click();
  await expect(page.locator(".pom-start")).toHaveText("이어하기");
  await page.locator(".pom-start").click();
  await expect(page.locator(".pom-start")).toHaveText("일시정지");
  expect(await rings()).toBe(2);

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

// Measure the post-gain signal, not the number of future oscillator starts.
function monitorBells() {
  window.heard = 0;
  const create = AudioContext.prototype.createGain;
  AudioContext.prototype.createGain = function () {
    const gain = create.call(this);
    const probe = this.createAnalyser();
    probe.fftSize = 16384;
    gain.connect(probe);
    const samples = new Float32Array(probe.fftSize);
    const id = setInterval(() => {
      probe.getFloatTimeDomainData(samples);
      if (samples.some(value => Math.abs(value) > 0.02)) {
        window.heard++;
        clearInterval(id);
      }
    }, 50);
    return gain;
  };
}
const heard = page => page.evaluate(() => window.heard);

test("the first start click unlocks a restored popup and rings once", async ({ playwright, baseURL }) => {
  const browser = await playwright.chromium.launch({
    args: ["--autoplay-policy=document-user-activation-required"],
  });
  try {
    const page = await browser.newPage({ baseURL });
    await page.addInitScript(monitorBells);
    await page.addInitScript(() => localStorage.setItem("wild-studyroom:pomodoro:popup:bell", "on"));
    await page.goto("/live/pomodoro");
    const bell = page.getByRole("button", { name: "구간 전환 알림음" });
    await expect(bell).toHaveAttribute("title", "화면을 누르면 알림음이 활성화돼요");
    await page.mouse.move(30, 30);
    const start = page.locator(".pom-start");
    await start.click();
    await expect.poll(() => heard(page)).toBe(1);
    await page.getByRole("button", { name: "현재 구간 초기화" }).click();
    await expect(start).toHaveText("시작");
    await start.click();
    await expect.poll(() => heard(page)).toBe(2);
  } finally {
    await browser.close();
  }
});

test("popup and OBS ring once each for skip, start and a background transition", async ({
  page, browser, baseURL,
}) => {
  const obs = await browser.newPage();
  try {
    for (const target of [page, obs]) {
      await target.addInitScript(monitorBells);
      await target.addInitScript(() => {
        // Model a background Space: the display tick never gets to advance the timer.
        const interval = window.setInterval.bind(window);
        window.setInterval = (callback, ms, ...args) =>
          interval(callback, ms === 250 ? 60000 : ms, ...args);
      });
    }
    const opening = page.waitForResponse(r => r.url().endsWith("/api/timer") && r.request().method() === "POST");
    await page.goto("/live/pomodoro");
    const { source } = await (await opening).json();
    await obs.goto(baseURL + "/live/pomodoro?source=" + source);
    await expect(obs.getByRole("timer")).toHaveText("25:00");
    await expect(obs.locator("button")).toHaveCount(0);
    await page.mouse.move(30, 30);
    await page.getByRole("button", { name: "구간 전환 알림음" }).click();
    await expect.poll(() => heard(page)).toBe(1);
    expect(await heard(obs)).toBe(0);

    await page.getByRole("button", { name: "다음 구간" }).click();
    await expect.poll(() => heard(page)).toBe(2);
    await expect.poll(() => heard(obs)).toBe(1);
    await page.getByRole("button", { name: "뽀모도로 설정" }).click();
    await page.getByLabel("첫 집중 시간 따로 설정").check();
    await page.getByLabel("첫 집중 시간(초)").fill("2");
    await page.getByRole("button", { name: "적용하기" }).click();
    await expect(obs.getByRole("timer")).toHaveText("00:02");
    await page.mouse.move(50, 50);
    await page.locator(".pom-start").click();
    await expect.poll(() => heard(page)).toBe(3);
    await expect.poll(() => heard(obs)).toBe(2);

    // The start tone is separate from the first automatic transition.
    await expect.poll(() => heard(page)).toBe(4);
    await expect.poll(() => heard(obs)).toBe(3);
    for (const target of [page, obs]) {
      await expect(target.getByRole("timer")).toHaveAccessibleName(/집중/);
      await target.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(target.getByRole("timer")).toHaveAccessibleName(/휴식 시간/);
    }
    await page.waitForTimeout(350);
    expect(await heard(page)).toBe(4);
    expect(await heard(obs)).toBe(3);
    await obs.reload();
    await expect(obs.getByRole("timer")).toHaveAccessibleName(/휴식 시간/);
    expect(await heard(obs)).toBe(0);
  } finally {
    await obs.close();
  }
});

test("personal start and skip respect mute, pause cancels pending audio", async ({ page }) => {
  await page.addInitScript(monitorBells);
  await page.goto("/pomodoro");
  const bell = page.getByRole("button", { name: "구간 전환 알림음" });
  await bell.click();
  await expect.poll(() => heard(page)).toBe(1);
  await page.getByRole("button", { name: "뽀모도로 설정" }).click();
  await page.getByLabel("첫 집중 시간 따로 설정").check();
  await page.getByLabel("첫 집중 시간(초)").fill("1");
  await page.getByRole("button", { name: "적용하기" }).click();
  await page.locator(".pom-start").click();
  await page.locator(".pom-start").click();
  await expect(page.locator(".pom-start")).toHaveText("이어하기");
  await page.waitForTimeout(1250);
  expect(await heard(page)).toBe(2);
  const skip = page.getByRole("button", { name: "다음 구간" });
  await skip.click();
  await expect.poll(() => heard(page)).toBe(3);
  await bell.click();
  await skip.click();
  await page.locator(".pom-start").click();
  await page.waitForTimeout(250);
  expect(await heard(page)).toBe(3);
});
