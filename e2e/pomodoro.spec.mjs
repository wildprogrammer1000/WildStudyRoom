import { test, expect } from "@playwright/test";

test("streamer timer follows real deadlines and restores across reload without affecting the board", async ({
  page,
  context,
}) => {
  const t = Date.now();
  const at = (seconds) => page.clock.setFixedTime(new Date(t + seconds * 1000));
  await at(0);
  await page.goto("/live");
  await expect(page.locator(".banner")).toHaveCount(0);
  await page.locator(".invite").getByRole("button", { name: "뽀모도로 타이머" }).click();
  const timer = page.getByRole("timer");
  await expect(timer).toHaveText("25:00");
  await page.locator(".pom-start").click();
  await at(12);
  await expect(timer).toHaveText("24:48");
  await page.locator(".pom-start").click();
  await at(72);
  await page.reload();
  await expect(timer).toHaveText("24:48");
  await page.getByText("이어하기", { exact: true }).click();
  await page.getByRole("button", { name: "뽀모도로 접기" }).click();
  await at(25 * 60 + 61);
  await expect(page.locator(".pom-switch")).toContainText("휴식 시간 04:59");
  await page.locator(".pom-switch").click();
  await at(115 * 60 + 60);
  await expect(page.locator(".pom-phase")).toHaveText("휴식 시간");
  await expect(timer).toHaveText("05:00");
  await expect(page.locator(".pom-rounds .filled")).toHaveCount(4);
  await page.reload();
  await expect(timer).toHaveText("05:00");
  await page.getByRole("button", { name: "다음 구간" }).click();
  await expect(timer).toHaveText("25:00");
  await page.getByRole("button", { name: "현재 구간 초기화" }).click();
  await expect(page.locator(".pom-start")).toHaveText("시작");
  await page.getByText("좌석표만 보기").click();
  await expect(page.locator(".board .desk")).toHaveCount(24);
  await expect(page.locator(".pom-switch, .pomodoro")).toHaveCount(0);
  expect(await context.cookies()).toHaveLength(0);
});

test("the personal page works before check-in, persists, and never exposes stream tools", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".enter")).toBeEnabled();
  const link = page.getByRole("link", { name: "뽀모도로 타이머" });
  await link.click();
  await expect(page).toHaveURL(/\/pomodoro$/);
  await expect(page.locator('a[href^="/live"], .desk, .pom-switch')).toHaveCount(0);
  await page.getByRole("button", { name: "뽀모도로 설정" }).click();
  await expect(page.getByRole("spinbutton")).toHaveCount(2);
  await expect(page.getByLabel("휴식 시간(분)", { exact: true })).toHaveValue("5");
  await page.getByLabel("집중 시간(분)", { exact: true }).fill("120");
  await page.getByText("적용하기").click();
  await expect(page.getByRole("timer")).toHaveText("120:00");
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [768, 1024],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const selector of [".pom-digits", ".pom-buttons"]) {
      const rect = await page.locator(selector).boundingBox();
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(height);
    }
  }
  await page.locator(".pom-start").click();
  await page.reload();
  await expect(page.locator(".pom-start")).toHaveText("일시정지");
  await page.getByRole("link", { name: "스터디카페로" }).click();
  await expect(page.locator(".enter")).toBeEnabled();
  await page.locator(".desk").nth(20).click();
  await page.locator(".enter").click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  const before = (await (await page.request.get("/api/room")).json()).active;
  await link.click();
  await expect(page.locator(".pom-start")).toHaveText("일시정지");
  await page.getByRole("button", { name: "현재 구간 초기화" }).click();
  await expect(page.getByRole("timer")).toHaveText("120:00");
  await page.goto("/live/pomodoro");
  await expect(page.getByRole("timer")).toHaveText("25:00");
  expect((await (await page.request.get("/api/room")).json()).active).toEqual(before);
  await page.goto("/");
  await page.getByText("퇴실하기").click();
  await page.locator("dialog").getByText("퇴실하기").click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
});

test("both broadcast popups support fullscreen; timer syncs in both directions without changing the board", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/live");
  await page.locator(".pom-switch").click();
  async function popup(name, route) {
    await page.getByRole("button", { name: name + " 팝업", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: name + " 팝업" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("timer")).toHaveCount(name === "뽀모도로" ? 1 : 0);
    await page.getByRole("button", { name: name + " OBS 주소 복사" }).click();
    await expect(page.getByText("복사 완료", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(baseURL + route);
    const opened = page.waitForEvent("popup");
    await page.getByRole("button", { name: name + " 팝업 열기" }).click();
    const source = await opened;
    await expect(source).toHaveURL(baseURL + route);
    await expect(source.locator(".broadcast-frame .expand")).toHaveCSS("opacity", "0");
    await source.keyboard.press("f");
    await expect.poll(() => source.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await source.locator("main").dblclick({ position: { x: 15, y: 15 } });
    await expect.poll(() => source.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await page.bringToFront();
    await dialog.getByRole("button", { name: "닫기" }).click();
    return source;
  }
  const board = await popup("좌석표", "/live/seats");
  await expect(board.locator(".desk")).toHaveCount(24);
  await expect(board.getByRole("timer")).toHaveCount(0);
  const timer = await popup("뽀모도로", "/live/pomodoro");
  await expect(timer.locator("header, .desk, .pom-switch")).toHaveCount(0);
  await page.getByRole("button", { name: "다음 구간" }).click();
  await expect(timer.getByRole("timer")).toHaveText("05:00");
  await expect(page.locator(".pom-top")).toHaveText("휴식 시간");
  await expect(page.locator(".tomato")).toHaveCount(0);
  await expect(page.locator(".pom-rounds i")).toHaveCount(4);
  await expect(timer.locator(".pom-top, .pom-track")).toHaveCount(0);
  await timer.bringToFront();
  await timer.keyboard.press("Space");
  await expect(page.locator(".pom-start")).toHaveText("일시정지");
  await expect(timer.locator(".pom-buttons")).toHaveCSS("opacity", "0");
  await timer.mouse.move(20, 20);
  await expect(timer.locator(".pom-buttons")).toHaveCSS("opacity", "1");
  await timer.getByRole("button", { name: "현재 구간 초기화" }).click();
  await expect(page.locator(".pom-start")).toHaveText("시작");
  await timer.close();
  await board.close();
  expect(await context.cookies()).toHaveLength(0);
});

test("transparent broadcast preview, popup and OBS link agree without exposing seat controls", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto("/live?status=off");
  await page.getByRole("button", { name: "뽀모도로 팝업", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "뽀모도로 팝업" });
  await expect(dialog.getByRole("timer")).toHaveText("25:00");
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await expect(dialog.locator(".pom-buttons")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "투명" })).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.locator(".pom-source")).toHaveCSS("background-image", "none");
  await dialog.getByRole("button", { name: "뽀모도로 OBS 주소 복사" }).click();
  const url = baseURL + "/live/pomodoro";
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
  const opened = page.waitForEvent("popup");
  await dialog.getByRole("button", { name: "뽀모도로 팝업 열기" }).click();
  const popup = await opened;
  await expect(popup).toHaveURL(url);
  await expect(popup.getByRole("timer")).toHaveText("25:00");
  for (const selector of ["body", "main"]) {
    await expect(popup.locator(selector)).toHaveCSS("background-image", "none");
    await expect(popup.locator(selector)).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await popup.mouse.move(20, 20);
  await popup.getByRole("button", { name: "다음 구간" }).click();
  await expect(dialog.getByRole("timer")).toHaveText("05:00");
  async function checkDigitsOnly(screen) {
    await expect(screen.locator(".pom-top, .pom-track, .tomato")).toHaveCount(0);
    await expect(screen.getByRole("timer")).toHaveAccessibleName("휴식 시간 남은 시간 05:00");
    const frame = await screen.locator(".pom-source").boundingBox();
    const digits = await screen.getByRole("timer").boundingBox();
    for (const [axis, size] of [
      ["x", "width"],
      ["y", "height"],
    ]) {
      expect(digits[size]).toBeLessThan(frame[size]);
      expect(digits[axis] + digits[size] / 2).toBeCloseTo(frame[axis] + frame[size] / 2, 0);
    }
  }
  await checkDigitsOnly(dialog);
  await checkDigitsOnly(popup);
  await popup.goto(url + "?bg=transparent");
  await popup.setViewportSize({ width: 320, height: 640 });
  await checkDigitsOnly(popup);
  await popup.close();
  await page.keyboard.press("Escape");
  await expect(page.locator(".board-link")).toHaveAttribute("href", "/live/seats?status=off");
});

test("chroma keys follow the preview and OBS URL, and changing color keeps the timer running", async ({
  page,
  context,
  baseURL,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/live");
  const launch = page.getByRole("button", { name: "뽀모도로 팝업", exact: true });
  await launch.click();
  const preview = page.locator(".source-preview");
  await page.getByRole("button", { name: "초록" }).click();
  await expect(preview).toHaveCSS("background-color", "rgb(0, 255, 0)");
  await page.reload();
  await launch.click();
  await expect(preview).toHaveCSS("background-color", "rgb(0, 255, 0)");
  const copy = page.getByRole("button", { name: "뽀모도로 OBS 주소 복사" });
  const url = baseURL + "/live/pomodoro";
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url + "?bg=00ff00");
  await page.getByLabel("크로마키 색상 코드").fill("#F012ab");
  await expect(preview).toHaveCSS("background-color", "rgb(240, 18, 171)");
  await expect(page.getByText("복사 완료")).toHaveCount(0);
  await page.getByLabel("크로마키 색상 직접 선택").fill("#ff00ff");
  await expect(preview).toHaveCSS("background-color", "rgb(255, 0, 255)");
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "뽀모도로 팝업 열기" }).click();
  const popup = await opened;
  await expect(popup).toHaveURL(url + "?bg=ff00ff");
  const frame = popup.locator("main");
  await expect(frame).toHaveCSS("background-color", "rgb(255, 0, 255)");
  await expect(popup.getByRole("timer")).toHaveText("25:00");
  await popup.keyboard.press("Space");
  await expect(popup.locator(".pom-start")).toHaveText("일시정지");
  const palette = popup.getByRole("button", { name: "크로마키 설정" });
  await popup.mouse.move(20, 20);
  await palette.click();
  await popup.getByRole("button", { name: "파랑" }).click();
  await popup.getByRole("button", { name: "취소" }).click();
  await expect(frame).toHaveCSS("background-color", "rgb(255, 0, 255)");
  await palette.click();
  await popup.getByRole("button", { name: "파랑" }).click();
  await popup.getByRole("button", { name: "적용하기" }).click();
  await expect(popup).toHaveURL(url + "?bg=0000ff");
  await expect(frame).toHaveCSS("background-color", "rgb(0, 0, 255)");
  await expect(popup.locator(".pom-start")).toHaveText("일시정지");
  await expect(preview).toHaveCSS("background-color", "rgb(0, 0, 255)");
  await popup.reload();
  await expect(frame).toHaveCSS("background-color", "rgb(0, 0, 255)");
  await popup.goto(url + "?bg=invalid");
  await expect(frame).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await popup.close();
  await page.getByRole("button", { name: "투명" }).click();
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
});

test("a saved legacy break uses the configured regular break without losing progress", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("wild-studyroom:pomodoro:personal", JSON.stringify({
      session: "personal",
      state: {
        phase: "long",
        completed: 4,
        durations: { focus: 40, short: 7, long: 15 },
        remainingMs: 15 * 60_000,
        deadline: null,
      },
    }));
  });
  await page.goto("/pomodoro");
  await expect(page.getByRole("timer")).toHaveText("07:00");
  await expect(page.locator(".pom-summary")).toContainText("집중 완료 4회");
  await page.getByRole("button", { name: "다음 구간" }).click();
  await expect(page.getByRole("timer")).toHaveText("40:00");
  await expect(page.locator(".pom-summary")).toContainText("휴식 7분");
});

test("one-off minutes and seconds lead into the normal break and repeating focus", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const start = Date.now();
  const at = (seconds) => page.clock.setFixedTime(new Date(start + seconds * 1000));
  await at(0);
  await page.goto("/pomodoro");
  await page.getByRole("button", { name: "뽀모도로 설정" }).click();
  await page.getByLabel("첫 집중 시간 따로 설정").check();
  const apply = page.getByRole("button", { name: "적용하기" });
  await expect(apply).toBeDisabled();
  await page.getByLabel("첫 집중 시간(초)").fill("30");
  await expect(apply).toBeEnabled();
  await page.getByLabel("첫 집중 시간(분)").fill("120");
  await expect(apply).toBeDisabled();
  await page.getByLabel("첫 집중 시간(분)").fill("12");
  await page.getByLabel("집중 시간(분)", { exact: true }).fill("40");
  await page.getByLabel("휴식 시간(분)").fill("7");
  await apply.click();
  const timer = page.getByRole("timer");
  await expect(timer).toHaveText("12:30");
  await expect(page.locator(".pom-start")).toHaveText("시작");
  await page.locator(".pom-start").click();
  await at(30);
  await page.reload();
  await expect(timer).toHaveText("12:00");
  await at(750);
  await expect(timer).toHaveText("07:00");
  await expect(page.locator(".pom-phase")).toHaveText("휴식");
  await at(750 + 420);
  await expect(timer).toHaveText("40:00");
  await expect(page.locator(".pom-phase")).toHaveText("집중");
  await page.getByRole("button", { name: "뽀모도로 설정" }).click();
  await expect(page.getByLabel("첫 집중 시간 따로 설정")).not.toBeChecked();
});
