import { expect, test } from "@playwright/test";

test("nickname checks reset on edit, handle a lost race and sync to another tab", async ({
  page, context, request, baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "메뉴 열기" });
  await menu.click();
  const guest = page.getByRole("button", { name: "사용자 정보" });
  await expect(guest).toContainText(/사용자 \d{4}/);
  const otherTab = await context.newPage();
  await otherTab.goto("/");
  await expect(otherTab.locator(".guest")).toContainText(/사용자 \d{4}/);
  await guest.click();
  const dialog = page.getByRole("dialog", { name: "사용자 정보" });
  const edit = dialog.getByRole("button", { name: "닉네임 변경" });
  await edit.click();
  const field = dialog.getByRole("textbox", { name: "새 닉네임" });
  const check = dialog.getByRole("button", { name: "중복 확인" });
  const save = dialog.getByRole("button", { name: "저장", exact: true });
  await field.fill("이 름");
  await expect(check).toBeDisabled();
  await expect(dialog.getByRole("status")).toContainText("공백");
  await field.fill("열공중");
  await check.click();
  await expect(save).toBeEnabled();
  await field.fill("열공중_A");
  await expect(save).toBeDisabled();
  await check.click();
  await expect(save).toBeEnabled();
  await request.get("/api/room");
  const claimed = await request.post("/api/nickname", {
    headers: { Origin: baseURL }, data: { nickname: "열공중_a" },
  });
  expect(claimed.ok()).toBeTruthy();
  await save.click();
  await expect(dialog.getByRole("status")).toContainText("이미 사용 중");
  await expect(save).toBeDisabled();
  const name = "하루하루꾸준히공부하는밤";
  await field.fill(name);
  await check.click();
  await expect(dialog.getByRole("status")).toContainText("사용할 수 있는");
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await save.click();
  await expect(dialog.getByRole("heading")).toHaveText(name);
  await expect(otherTab.locator(".guest")).toContainText(name);
  await edit.click();
  await expect(field).toHaveValue(name);
  await expect(check).toBeDisabled();
  await field.fill("취소할이름");
  await dialog.getByRole("button", { name: "취소" }).click();
  await expect(dialog.getByRole("heading")).toHaveText(name);
  await page.reload();
  await menu.click();
  await guest.click();
  await expect(dialog.getByRole("heading")).toHaveText(name);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});
