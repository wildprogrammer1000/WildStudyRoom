import { test, expect } from "@playwright/test";
import { timeText } from "../src/time.ts";

const button = (page, name) => page.getByRole("button", { name, exact: true });

test("extension previews, then syncs one visit to another tab, the broadcast and the original QR", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.locator(".desk").nth(15).click();
  await page.locator(".enter").click();
  const link = await page.locator(".paper .receipt-code").getAttribute("href");
  const { active } = await (await page.request.get("/api/room")).json();
  const [other, broadcast, verified] = await Promise.all([
    context.newPage(),
    context.newPage(),
    context.newPage(),
  ]);
  await Promise.all([other.goto("/"), broadcast.goto("/live/seats"), verified.goto(link)]);
  await expect(verified.locator(".verify-time strong")).not.toHaveText("--:--:--");
  await expect(broadcast.locator(".desk").nth(15).locator("time")).toHaveAttribute(
    "datetime",
    new Date(active.endsAt).toISOString(),
  );
  await button(other, "영수증").click();
  await expect(other.locator(".paper")).toContainText("이용권1시간");
  await page.keyboard.press("Escape");
  const trigger = button(page, "시간 연장");
  const dialog = page.getByRole("dialog", { name: "시간 연장" });
  await expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
  const height = (await page.locator(".studying").boundingBox()).height;
  await trigger.click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.matches(":modal"))).toBe(true);
  expect((await page.locator(".studying").boundingBox()).height).toBe(height);
  await expect(button(dialog, "+30분")).toBeFocused();
  await expect(dialog.locator(".extension-preview span")).toHaveText(
    timeText(active.endsAt, active.startedAt),
  );
  await button(dialog, "+2시간").click();
  await expect(page.locator(".extension-preview strong")).toHaveText(
    timeText(active.endsAt + 120 * 60_000, active.startedAt),
  );
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await button(dialog, "닫기").click();
  await expect(dialog).toBeHidden();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(dialog).toBeHidden();
  await expect(page.locator(".summary")).toContainText(timeText(active.endsAt, active.startedAt));
  await trigger.click();
  await expect(button(page, "+30분")).toHaveAttribute("aria-pressed", "true");
  await button(page, "+1시간").click();
  const end = active.endsAt + 60 * 60_000;
  const until = timeText(end, active.startedAt);
  await expect(page.locator(".extension-preview strong")).toHaveText(until);
  await button(page, "1시간 연장하기").click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".summary")).toContainText("퇴실 예정" + until);
  await expect(page.locator(".toast")).toContainText("1시간 연장했어요");
  for (const view of [broadcast, other, page]) {
    await expect(view.locator(".desk").nth(15).locator("time")).toHaveAttribute(
      "datetime",
      new Date(end).toISOString(),
    );
  }
  for (const dl of [other.locator(".paper dl"), verified.locator(".verify-content dl")]) {
    await expect(dl).toContainText("최초 이용권1시간추가 연장+1시간연장 횟수1회");
    await expect(dl).toContainText("퇴실 예정" + until);
  }
  await expect(other.locator(".receipt-code")).toHaveAttribute("href", link);
  // Extend from a mobile tab while another device is still previewing the old deadline.
  await trigger.click();
  await other.keyboard.press("Escape");
  await other.setViewportSize({ width: 375, height: 790 });
  await button(other, "시간 연장").click();
  await button(other, "30분 연장하기").click();
  await expect(other.locator(".toast")).toContainText("30분 연장했어요");
  await expect(dialog).toBeHidden();
  await expect(page.locator(".summary")).toContainText(
    "퇴실 예정" + timeText(end + 30 * 60_000, active.startedAt),
  );
  await expect(verified.locator(".verify-content dl")).toContainText("추가 연장+1시간 30분연장 횟수2회");
  await button(page, "퇴실하기").click();
  await button(page.locator("dialog"), "퇴실하기").click();
  await expect(page.locator(".paper")).toContainText("순공시간");
  await expect(verified.locator(".verify-heading")).toContainText("이용 완료");
  await page.keyboard.press("Escape");
  await button(page, "공부 이용 내역").click();
  await expect(page.locator(".record-date")).toHaveCount(1);
  await page.locator(".record-date").click();
  await expect(page.locator(".receipt-code")).toHaveAttribute("href", link);
  await expect(page.locator(".paper")).toContainText("추가 연장+1시간 30분연장 횟수2회");
});

test("mobile warnings, overnight preview and limits follow the current booking", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.routeWebSocket("**/api/ws", () => {});
  const endsAt = Date.UTC(2030, 0, 1, 14, 40);
  let minutes = 690;
  let remaining = 9 * 60_000;
  await page.route("**/api/room", (route) =>
    route.fulfill({
      json: {
        guest: "1234",
        now: endsAt - remaining,
        active: {
          id: "demo",
          seat: 1,
          minutes,
          startedAt: endsAt - minutes * 60_000,
          endsAt,
          leftAt: null,
          extendedMinutes: minutes - 240,
          extensionCount: minutes === 690 ? 5 : 6,
        },
        occupied: [1],
        seats: [{ seat: 1, visit: "abc", endsAt }],
        cheers: [],
      },
    }),
  );
  await page.goto("/");
  const panel = page.locator(".studying");
  await expect(panel).toHaveAttribute("data-urgency", "soon");
  await expect(panel.getByRole("status")).toHaveCount(0);
  remaining = 4 * 60_000;
  await page.reload();
  await expect(panel.getByRole("status")).toContainText("더 공부하시겠어요?");
  await button(page, "시간 연장").click();
  const popup = page.getByRole("dialog", { name: "시간 연장" });
  await expect(popup).toBeInViewport({ ratio: 1 });
  expect(await popup.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(button(page, "+1시간")).toBeDisabled();
  await expect(button(page, "+2시간")).toBeDisabled();
  await expect(button(page, "30분 연장하기")).toBeInViewport();
  await expect(page.locator(".extension-preview strong")).toHaveText("다음 날 00:10");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await button(page, "취소").click();
  await expect(page.getByRole("dialog", { name: "시간 연장" })).toBeHidden();
  remaining = 50_000;
  await page.reload();
  await expect(panel).toHaveAttribute("data-urgency", "critical");
  minutes = 720;
  await page.reload();
  await expect(panel.getByRole("status")).toContainText("최대 이용 시간인 12시간");
  await expect(button(page, "시간 연장")).toHaveCount(0);
  await expect(button(page, "퇴실하기")).toBeEnabled();
});

test("expiry closes an unconfirmed extension and shows the completed receipt", async ({ page }) => {
  const endsAt = Date.UTC(2030, 0, 1, 14, 40);
  const receipt = {
    id: "ef621d12-92f5-474a-ae23-49cc790fa293",
    seat: 2,
    startedAt: endsAt - 90 * 60_000,
    endsAt,
    minutes: 90,
    leftAt: null,
    extendedMinutes: 30,
    extensionCount: 1,
    restStartedAt: endsAt - 15 * 60000,
    restMs: 15 * 60000,
    modeRevision: 3,
  };
  let expired = false;
  await page.routeWebSocket("**/api/ws", () => {});
  await page.route("**/api/room", (route) =>
    route.fulfill({
      json: {
        guest: "4321",
        now: expired ? endsAt : endsAt - 30_000,
        active: expired ? null : receipt,
        occupied: expired ? [] : [2],
        seats: expired ? [] : [{ seat: 2, visit: "visit", endsAt }],
        cheers: [],
      },
    }),
  );
  await page.route("**/api/verify/" + receipt.id, (route) =>
    route.fulfill({ json: { now: endsAt, receipt } }),
  );
  await page.goto("/");
  await button(page, "시간 연장").click();
  await button(page, "+2시간").click();
  expired = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.locator(".study-chart")).toContainText("총 이용 01:30:00");
  await expect(page.locator(".study-slice")).toHaveText(["순공시간67%01:00:00", "휴식시간33%00:30:00"]);
  await expect(page.locator(".paper")).toContainText("추가 연장+30분연장 횟수1회");
  await expect(page.locator(".studying")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "입실하기")).toBeVisible();
});
