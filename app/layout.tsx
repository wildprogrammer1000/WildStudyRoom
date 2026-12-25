import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { WhiteNoiseProvider } from "../src/white-noise";
import { UpdateNotice } from "../src/update-notice";
import "../src/style.css";
import "../src/seats.css";
import "../src/status.css";
import "../src/extension.css";
import "../src/devices.css";
import "../src/verify.css";
import "../src/study-mode.css";
import "../src/pomodoro.css";
import "../src/white-noise.css";
import "../src/vip.css";
import "../src/admission.css";
import "../src/rankings.css";
import "../src/support.css";

// Each SSR request gets a unique script nonce, current seat map and server time.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  applicationName: "야생",
  title: { default: "야생 | 온라인 스터디카페", template: "%s · 야생 | 온라인 스터디카페" },
  description: "온라인 스터디카페 야생에서 회원가입 없이 빈자리를 골라 함께 공부하세요. 뽀모도로 타이머로 집중하고 오늘의 공부 시간을 스터디 티켓으로 남길 수 있어요.",
  icons: { icon: "/favicon.svg" },
};
export const viewport: Viewport = { themeColor: "#f6f5fe" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <WhiteNoiseProvider>{children}</WhiteNoiseProvider>
        <UpdateNotice buildId={process.env.ROOM_BUILD_ID!} />
      </body>
    </html>
  );
}
