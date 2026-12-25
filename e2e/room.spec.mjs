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

test("streamer controls are separate from desktop and mobile guest navigation", async ({ page, baseURL }) => {
  for (const size of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "내 영수증" })).toBeEnabled();
    await expect(page.locator('a[href^="/streamer"],a[href="/live"],a[href="/seats"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: /방송 모드|좌석표만 보기/ })).toHaveCount(0);
    await expect(page.locator("nav")).not.toContainText("방송");
  }

  // Even a browser with a guest cookie must not request private records in OBS.
  const requests = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) requests.push(pathname);
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/streamer");
  await expect(page.locator(".guest,.inbox,.controls")).toHaveCount(0);
  const switchView = page.getByRole("link", { name: "좌석표만 보기" });
  await expect(switchView).toHaveAttribute("href", "/streamer/seats");
  expect(decode(await page.locator(".invite > svg").screenshot())).toBe(baseURL + "/");
  await switchView.click();
  await expect(page).toHaveURL(baseURL + "/streamer/seats");
  await expect(page.locator(".desk")).toHaveCount(24);
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(baseURL + "/streamer");
  await expect(switchView).toBeVisible();
  expect([...new Set(requests)]).toEqual(["/api/seats"]);
});

test("seat board, personal message, receipt QR and public record follow one visit", async ({
  page,
  browser,
  baseURL,
}) => {
  const board = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  const viewer = await browser.newPage({ viewport: { width: 375, height: 810 } });
  const frames = [];
  board.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => frames.push(JSON.parse(payload))));
  await board.goto("/streamer");
  await board.getByRole("link", { name: "좌석표만 보기" }).click();
  await expect(board).toHaveURL(baseURL + "/streamer/seats");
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
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:14679\/verify\//);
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
});

test("device QR and saved backup QR open the same guest once, without silent login", async ({
  page,
  browser,
  baseURL,
}) => {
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
      await device.goto(url);
      await expect(device).toHaveURL(baseURL + "/connect");
      await device.getByText(recovery ? "기록 복구하기" : "이 기기 연결하기").click();
      if (repeat) await expect(device.getByRole("alert")).toContainText("이미 사용");
      else await expect(device.locator(".desk.chosen")).toContainText("05");
      await device.close();
    }
  }
  await page.getByText("퇴실하기").click();
  await page.locator("dialog").getByText("퇴실하기").click();
  await expect(page.locator(".paper")).toContainText("공부 시간");
});
