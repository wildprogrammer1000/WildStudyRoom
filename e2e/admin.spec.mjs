import { test, expect } from "@playwright/test";

const button = (page, name) => page.getByRole("button", { name, exact: true });
test("administrator manages users, replies privately and publishes to open pages", async ({
  page,
  browser,
  baseURL,
}) => {
  const visitor = await browser.newPage({ viewport: { width: 320, height: 680 } });
  const timer = await browser.newPage();
  try {
    await Promise.all([page.goto("/admin"), visitor.goto(baseURL + "/"), timer.goto(baseURL + "/pomodoro")]);
    await page.getByLabel("아이디").fill("admin");
    await page.getByLabel("비밀번호").fill("password");
    await button(page, "로그인").click();
    await expect(page.getByRole("heading", { name: "초기 비밀번호 변경" })).toBeVisible();
    await page.getByLabel("현재 비밀번호").fill("password");
    await page.getByLabel("새 비밀번호", { exact: true }).fill("E2E-123!");
    await page.getByLabel("새 비밀번호 확인").fill("E2E-123!");
    await button(page, "비밀번호 변경").click();
    await expect(page.getByText("일별 이용자")).toBeVisible();

    const menu = button(visitor, "메뉴 열기");
    await menu.click();
    const drawer = visitor.getByRole("dialog", { name: "메뉴" });
    await expect(drawer).toBeVisible();
    await visitor.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await menu.click();
    await button(visitor, "문의하기").click();
    await expect(drawer).not.toBeVisible();
    await button(visitor, "새 문의 작성").click();
    await visitor.getByLabel("제목").fill("퇴실 시간 문의");
    await visitor.getByLabel("내용").fill("시간 연장이 가능한가요?");
    await button(visitor, "문의 보내기").click();
    await visitor.getByText("퇴실 시간 문의").click();
    await button(page, "문의 관리").click();
    await page.getByLabel("답변 대기만").check();
    await button(page, "답변").click();
    await page.getByLabel("답변 내용").fill("시간 연장 버튼을 누르세요.");
    await button(page, "답변 저장").click();
    await expect(visitor.getByText("시간 연장 버튼을 누르세요.")).toBeVisible();
    await visitor.keyboard.press("Escape");
    await expect(page.getByText("총 0건")).toBeVisible();

    await button(page, "공지사항").click();
    await button(page, "공지 추가").click();
    await page.getByLabel("제목").fill("오늘의 공지");
    await page.getByLabel("내용").fill("스터디카페 운영 안내");
    await button(page, "저장").click();
    for (const target of [visitor, timer]) {
      await expect(target.locator(".notice-strip")).toContainText("오늘의 공지", { timeout: 3000 });
      await target.locator(".notice-strip button").click();
      await expect(target.getByText("스터디카페 운영 안내")).toBeVisible();
    }
    await button(page, "수정").click();
    await page.getByLabel("제목").fill("변경된 공지");
    await button(page, "저장").click();
    await expect(visitor.locator(".notice-strip button")).toContainText("변경된 공지");
    await page.locator(".row-actions .remove").click();
    await button(page, "삭제").click();
    await expect(visitor.locator(".notice-strip")).toHaveCount(0);
    await expect(timer.locator(".notice-strip")).toHaveCount(0);

    await button(page, "사용자").click();
    await button(page, "사용자 추가").click();
    await page.getByLabel("닉네임").fill("초대학생");
    await button(page, "저장").click();
    await expect(page.getByLabel("초대 링크")).toHaveValue(/connect#link:/);
    await button(page, "닫기").click();
    await button(page, "초대학생").click();
    await page.getByLabel("닉네임").fill("수정학생");
    await button(page, "저장").click();
    await expect(button(page, "수정학생")).toBeVisible();
    await page.getByLabel("검색어").fill("수정학생");
    await button(page, "검색").click();
    await expect(page.getByText("총 1건")).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(button(page, "메뉴 열기")).toBeVisible();
    await expect(button(page, "수정학생")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    await page.locator(".row-actions .remove").click();
    await button(page, "삭제").click();
    await expect(page.getByText("총 0건")).toBeVisible();
    await button(page, "메뉴 열기").click();
    await button(page, "로그아웃").click();
    await expect(button(page, "로그인")).toBeVisible();
  } finally {
    await visitor.close();
    await timer.close();
  }
});
