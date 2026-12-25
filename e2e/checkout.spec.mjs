import { test, expect } from "@playwright/test";
import { timeText } from "../src/time.ts";

test("early checkout shows the saved exit time on both tabs, history and the QR record", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.locator(".desk").nth(12).click();
  await page.locator(".enter").click();
  const ticket = page.locator(".paper");
  await expect(ticket).toContainText("퇴실 예정");
  const link = await ticket.locator(".receipt-code").getAttribute("href");
  const other = await context.newPage();
  await other.goto("/");
  await other.getByRole("button", { name: "퇴실하기" }).click();
  const checkout = other.waitForResponse(
    (r) => r.url().endsWith("/api/room") && r.request().method() === "DELETE",
  );
  await other.locator("dialog").getByText("퇴실하기").click();
  const { checkedOut } = await (await checkout).json();
  expect(checkedOut.leftAt).toBeLessThan(checkedOut.endsAt);
  const actual = timeText(checkedOut.leftAt, checkedOut.startedAt);
  const scheduled = timeText(checkedOut.endsAt, checkedOut.startedAt);
  for (const view of [other, page]) {
    await expect(view.locator('.paper dt:has-text("퇴실 시간") + dd')).toHaveText(actual);
    await expect(view.locator(".paper")).not.toContainText(scheduled);
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "공부 이용 내역" }).click();
  await expect(page.locator(".record-date small")).toContainText("– " + actual);
  await page.locator(".record-date").click();
  await expect(ticket).toContainText("퇴실 시간" + actual);
  await page.goto(link);
  await expect(page.locator(".verify-content dl")).toContainText("퇴실 시간" + actual);
});
