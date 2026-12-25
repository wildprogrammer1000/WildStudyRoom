export async function checkIn(page, seat, duration = "1시간") {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("입실하기").click();
  await button(duration).click();
  await page.locator(".desk").nth(seat - 1).click();
  await button("선택 완료").click();
  await button("입실하기").click();
}
