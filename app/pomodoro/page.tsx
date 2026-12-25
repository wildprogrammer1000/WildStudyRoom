import { ArrowLeft } from "lucide-react";
import { Pomodoro } from "../../src/pomodoro";
import { Pixel } from "../../src/art";
import { FullscreenButton } from "../../src/fullscreen";

export const metadata = { title: "뽀모도로 타이머" };

export default function PomodoroPage() {
  return (
    <div className="pom-page">
      <header>
        <div className="wrap top">
          <h1>
            <img src="/favicon.svg" alt="" />
            야생 스터디룸
          </h1>
          <nav>
            <a href="/" className="nav-item">
              <ArrowLeft />
              스터디룸으로
            </a>
          </nav>
        </div>
      </header>
      <main className="wrap">
        <div className="pom-heading">
          <h2>
            <Pixel name="tomato" />
            뽀모도로 타이머
          </h2>
          <FullscreenButton />
        </div>
        <Pomodoro view="personal" />
      </main>
    </div>
  );
}
