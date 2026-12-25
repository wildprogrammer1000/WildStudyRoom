import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PNG } from "pngjs";
import jsQR from "jsqr";

function decode(buffer) {
  const png = PNG.sync.read(buffer);
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  expect(qr).toBeTruthy();
  return qr.data;
}

async function downloadPng(page, name) {
  const wait = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  const file = await wait;
  return readFile(await file.path());
}

// A page can look correct after React discards the server markup and re-renders.
// Check for that recovery path as well as uncaught browser and CSP errors.
function watchClient(...pages) {
  const errors = [];
  for (const page of pages) {
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (event) => {
      if (
        event.type() === "error" &&
        /hydrat|Minified React error|content security policy/i.test(event.text())
      ) {
        errors.push(event.text());
      }
    });
  }
  return errors;
}

test.describe("server-rendered pages without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the kiosk and streamer routes serve seat markup, fonts and security headers", async ({
    page,
    request,
    baseURL,
  }) => {
    const kiosk = await page.goto("/");
    expect(kiosk.status()).toBe(200);
    expect(kiosk.headers()["content-security-policy"]).toContain("default-src 'self'");
    await expect(page).toHaveTitle("야생 | 온라인 스터디카페");
    await expect(page.locator("h1")).toHaveText("야생 온라인 스터디카페");
    await expect(page.locator(".desk")).toHaveCount(24);
    await expect(page.locator(".enter")).toHaveText("입실하기");
    for (const file of ["Galmuri11-Bold.woff2", "Pretendard.woff2"]) {
      const font = await request.get("/fonts/" + file);
      expect(font.status()).toBe(200);
      expect(font.headers()["content-type"]).toContain("font/woff2");
    }

    for (const [old, current] of [
      ["/streamer", "/live"],
      ["/streamer/seats", "/live/seats"],
      ["/seats", "/live/seats"],
    ]) {
      const query = "?source=obs&layout=16%3A9";
      const redirect = await request.get(old + query, { maxRedirects: 0 });
      expect(redirect.status()).toBe(308);
      expect(new URL(redirect.headers().location, baseURL).href).toBe(baseURL + current + query);
      const response = await page.goto(current);
      expect(response.status()).toBe(200);
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      await expect(page.locator(".desk")).toHaveCount(24);
      await expect(page.locator(".guest,.inbox,.controls")).toHaveCount(0);
    }
    expect((await request.get("/missing-page")).status()).toBe(404);
    expect((await request.get("/missing.png")).status()).toBe(404);
  });

  test("a receipt link renders the current visit and reflects checkout without client fetches", async ({
    request,
    page,
    baseURL,
  }) => {
    // The API request fixture owns the guest cookie; the public viewer does not.
    const headers = { Origin: baseURL };
    expect((await request.get("/api/room")).status()).toBe(200);
    const entry = await request.post("/api/room", { headers, data: { seat: 17, minutes: 90 } });
    expect(entry.status()).toBe(200);
    const { active } = await entry.json();
    const url = "/verify/" + active.id;
    try {
      const response = await page.goto(url);
      expect(response.status()).toBe(200);
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      await expect(page.locator(".verify-heading span")).toHaveText("공부 중");
      await expect(page.locator(".verify-content dl")).toContainText("17번");
      await expect(page.locator(".verify-content dl")).toContainText("1시간 30분");
      await expect(page.locator(".verify-content dl")).toContainText("퇴실 예정");
      await expect(page.locator(".verify-footer")).toContainText(active.id.slice(0, 8).toUpperCase());
    } finally {
      const exit = await request.delete("/api/room", { headers, data: { id: active.id } });
      expect(exit.status()).toBe(200);
    }
    await page.reload();
    await expect(page.locator(".verify-heading span")).toHaveText("이용 완료");
    await expect(page.locator(".verify-content dl")).toContainText("퇴실 시간");
    await expect(page.locator(".verify-time")).toContainText("총 이용 시간");
    expect(await page.context().cookies()).toHaveLength(0);
  });
});

test("streamer controls are separate from desktop and mobile guest navigation", async ({
  page,
  baseURL,
}) => {
  const errors = watchClient(page);
  for (const size of [
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "내 영수증" })).toBeEnabled();
    await expect(page.locator('a[href^="/live"],a[href^="/streamer"],a[href="/seats"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /방송 모드|좌석표만 보기/ })).toHaveCount(0);
    await expect(page.locator("nav")).not.toContainText("방송");
    await expect(page.locator(".banner")).toHaveCount(0);
    await expect(page.locator("main > .kiosk:first-child .title-wrap .expand")).toBeVisible();
  }

  // Even a browser with a guest cookie must not request private records in OBS.
  const requests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) requests.push(pathname);
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/live");
  await expect(page.locator(".guest,.inbox,.controls")).toHaveCount(0);
  const fullscreen = page.locator(".title-wrap .expand");
  await fullscreen.click();
  await expect(fullscreen).toHaveAccessibleName("전체 화면 종료");
  await fullscreen.click();
  await expect(fullscreen).toHaveAccessibleName("전체 화면");
  const switchView = page.getByRole("link", { name: "좌석표만 보기" });
  await expect(switchView).toHaveAttribute("href", "/live/seats");
  expect(decode(await page.locator(".invite > svg").screenshot())).toBe(baseURL + "/");
  await switchView.click();
  await expect(page).toHaveURL(baseURL + "/live/seats");
  await expect(page.locator(".desk")).toHaveCount(24);
  // The 24 desk elements already exist on the server; wait for the client subscription.
  await expect(page.locator(".count")).toHaveText(/\d+ \/ 24석 남음/);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(baseURL + "/live");
  await expect(switchView).toBeVisible();
  expect([...new Set(requests)].sort()).toEqual(["/api/seats", "/api/version"]);
  expect(errors).toEqual([]);
});

test("seat board, personal message, receipt QR and public record follow one visit", async ({
  page,
  browser,
  baseURL,
}) => {
  const board = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const viewer = await browser.newPage({ viewport: { width: 375, height: 810 } });
  const errors = watchClient(page, board, visitor, viewer);
  const frames = [];
  board.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => frames.push(JSON.parse(payload))));
  await board.goto("/live");
  await board.getByRole("link", { name: "좌석표만 보기" }).click();
  await expect(board).toHaveURL(baseURL + "/live/seats");
  await expect(board.locator("header,.banner,.invite,.guest,.controls")).toHaveCount(0);
  await expect(board.locator(".desk")).toHaveCount(24);
  await expect.poll(() => frames.length).toBeGreaterThan(0);
  await Promise.all([visitor.goto("/"), page.goto("/")]);
  await page.locator(".desk").nth(7).click();
  await page.getByRole("button", { name: "90분" }).click();
  await page.locator(".enter").click();
  await expect(board.locator(".desk.taken time")).toHaveText(/^.*\d\d:\d\d$/, { timeout: 2500 });
  await expect(page.locator(".desk.chosen time")).toHaveCount(1);
  const link = await page.locator(".receipt-code").getAttribute("href");
  expect(link.startsWith(baseURL + "/verify/")).toBe(true);
  await page.evaluate(() => document.fonts.ready);
  expect(decode(await page.locator(".receipt-code").screenshot())).toBe(link);
  expect(decode(await downloadPng(page, "이미지 저장"))).toBe(link);
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await viewer.goto(link);
  await expect(viewer.locator(".verify-heading span")).toHaveText("공부 중");
  await expect(viewer.locator(".guest,.inbox,.controls")).toHaveCount(0);
  await visitor.locator(".desk.taken").click();
  await visitor.getByText("응원 메시지 보내기").click();
  const cheer = "오늘의 목표까지 함께 파이팅!";
  await visitor.locator("#cheer").fill(cheer);
  await visitor.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(visitor.getByText("08번 좌석에 응원을 보냈어요!")).toBeVisible();
  await expect(page.locator(".inbox")).toContainText("받은 응원 1", { timeout: 2500 });
  await page.locator(".inbox").click();
  await expect(page.locator(".cheer-list")).toContainText(cheer);
  await page.keyboard.press("Escape");
  await visitor.locator(".desk.taken").click();
  await page.getByText("퇴실하기").click();
  await page.locator("dialog").getByText("퇴실하기").click();
  await expect(page.locator(".receipt-code")).toHaveAttribute("href", link);
  await expect(board.locator(".desk.taken")).toHaveCount(0);
  await expect(visitor.getByText("좌석 이용이 끝났어요")).toBeVisible();
  await expect(viewer.locator(".verify-heading span")).toHaveText("이용 완료");
  expect(await viewer.context().cookies()).toHaveLength(0);
  expect(await board.context().cookies()).toHaveLength(0);
  expect(frames.some((f) => f.seats.some((s) => s.seat === 8))).toBeTruthy();
  expect(frames.every((f) => f.type === "room")).toBeTruthy();
  expect(JSON.stringify(frames)).not.toContain(cheer);
  await Promise.all([board.close(), visitor.close(), viewer.close()]);
  expect(errors).toEqual([]);
});

test("device QR and saved backup QR open the same guest once, without silent login", async ({
  page,
  browser,
  baseURL,
}) => {
  const errors = watchClient(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.locator(".desk").nth(4).click();
  await page.locator(".enter").click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  for (const recovery of [false, true]) {
    await page.locator(".guest").click();
    await page.getByText(recovery ? "복구 QR 만들기" : "다른 기기 연결").click();
    await page.getByText(recovery ? "복구 QR 발급" : "연결 QR 발급").click();
    await expect(page.locator(".device-code canvas")).toBeVisible();
    const buffer = recovery
      ? await downloadPng(page, "QR 저장")
      : await page.locator(".device-code canvas").screenshot();
    const url = decode(buffer);
    expect(url.startsWith(baseURL + "/connect#" + (recovery ? "recovery" : "link") + ":")).toBe(true);
    await page.keyboard.press("Escape");
    for (const repeat of [false, true]) {
      const device = await browser.newPage();
      const deviceErrors = watchClient(device);
      await device.goto(url);
      await expect(device).toHaveURL(baseURL + "/connect");
      await device.getByText(recovery ? "기록 복구하기" : "이 기기 연결하기").click();
      if (repeat) await expect(device.locator("main").getByRole("alert")).toContainText("이미 사용");
      else await expect(device.locator(".desk.chosen")).toContainText("05");
      await device.close();
      expect(deviceErrors).toEqual([]);
    }
  }
  await page.getByText("퇴실하기").click();
  await page.locator("dialog").getByText("퇴실하기").click();
  await expect(page.locator(".paper")).toContainText("공부 시간");
  expect(errors).toEqual([]);
});
