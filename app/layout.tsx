import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { UpdateNotice } from "../src/update-notice";
import "../src/style.css";
import "../src/seats.css";
import "../src/status.css";
import "../src/devices.css";
import "../src/verify.css";
import "../src/pomodoro.css";

// Each SSR request gets a unique script nonce, current seat map and server time.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: { default: "야생 스터디룸", template: "%s · 야생 스터디룸" },
  description: "빈자리를 골라 함께 공부하고, 오늘의 집중 시간을 영수증으로 모아 보세요.",
  icons: { icon: "/favicon.svg" },
};
export const viewport: Viewport = { themeColor: "#f6f5fe" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko">
      <body>
        {children}
        <UpdateNotice buildId={process.env.ROOM_BUILD_ID!} />
      </body>
    </html>
  );
}
