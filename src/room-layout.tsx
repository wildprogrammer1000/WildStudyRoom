import { useEffect, useState, type ReactNode } from "react";
import { CalendarDays, Check, DoorOpen, Maximize, Minimize } from "lucide-react";
import { CAPACITY, type SeatInfo } from "../lib/room";
import { Pixel } from "./art";
import { clock, dateText, pad, timeText } from "./time";

const seats = Array.from({ length: CAPACITY }, (_, i) => i + 1);

export function Digits({ text }: { text: string }) {
  return (
    <span className="digits" aria-label={text}>
      {[...text].map((digit, i) => (
        <span key={i} aria-hidden="true">
          {digit}
        </span>
      ))}
    </span>
  );
}

function Banner({ now, count }: { now: number; count?: number }) {
  const [full, setFull] = useState<boolean | null>(null);
  useEffect(() => {
    if (!document.fullscreenEnabled) return;
    const update = () => setFull(Boolean(document.fullscreenElement));
    update();
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  return (
    <section className="banner" aria-label="스터디룸 시계">
      <div className="date">
        <CalendarDays size={17} />
        {dateText(now, true)}
      </div>
      <Digits text={clock(now)} />
      <div className="people">
        <i />
        {count == null ? (
          "좌석 확인 중"
        ) : (
          <span>
            현재 <b>{count}명</b>이 공부 중이에요
          </span>
        )}
      </div>
      {full !== null && (
        <button
          className="expand"
          title={full ? "전체 화면 종료" : "전체 화면"}
          aria-label={full ? "전체 화면 종료" : "전체 화면"}
          onClick={() =>
            void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen())
          }
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
      )}
    </section>
  );
}

export function SeatMap({
  occupied,
  selected,
  now,
  mine,
  onVisit,
  onSelect,
  locked,
}: {
  occupied?: SeatInfo[];
  now: number;
  mine?: number;
  onVisit?: (info: SeatInfo) => void;
  selected?: number;
  onSelect?: (seat: number) => void;
  locked: boolean;
}) {
  return (
    <section className="panel map" aria-label="좌석 현황">
      <div className="map-head">
        <div className="title-wrap">
          <h2>
            <Pixel name="seat" />
            좌석 현황
          </h2>
          <span className="count">
            {occupied ? CAPACITY - occupied.length : "–"} / {CAPACITY}석 남음
          </span>
        </div>
        <div className="legend">
          <span>
            <i />
            이용 가능
          </span>
          {onSelect && (
            <span>
              <i className="chosen" />
              선택
            </span>
          )}
          <span>
            <i className="taken" />
            이용 중 · 퇴실 예정 시각
          </span>
        </div>
      </div>
      <div className="seats">
        {seats.map((seat) => {
          const chosen = seat === selected;
          const info = occupied?.find((item) => item.seat === seat);
          const taken = Boolean(info && !chosen);
          const until = info ? timeText(info.endsAt, now) : "";
          const label = pad(seat) + "번 좌석";
          return (
            <button
              key={seat}
              className={`desk ${chosen ? "chosen" : taken ? "taken" : ""}`}
              aria-label={
                label + (info ? (chosen ? ", 내 좌석" : ", 이용 중") + ", " + until + " 퇴실 예정" : "")
              }
              aria-haspopup={taken && onVisit ? "dialog" : undefined}
              title={taken && onVisit ? "좌석 메뉴 · 응원 메시지 보내기" : undefined}
              aria-pressed={chosen}
              disabled={locked || !occupied || (info ? !taken : !!mine)}
              onClick={() => (info ? onVisit?.(info) : onSelect?.(seat))}
            >
              <span className={info ? "in-use" : ""}>
                {pad(seat)}
                {info && (
                  <time dateTime={new Date(info.endsAt).toISOString()}>
                    {until.includes("다음 날") && <sup>+1</sup>}
                    {timeText(info.endsAt)}
                  </time>
                )}
                {chosen && (
                  <b>
                    <Check size={13} strokeWidth={3} />
                  </b>
                )}
              </span>
              {taken && <Pixel name="cat" />}
            </button>
          );
        })}
      </div>
      <div className="wall" aria-hidden="true">
        <Pixel name="plant" />
        <span />
        <div>
          <DoorOpen size={17} />
          출입구
        </div>
        <span />
        <Pixel name="plant" />
      </div>
    </section>
  );
}

export function RoomLayout({
  streamer = false,
  navigation,
  children,
  now,
  count,
  offline,
  refresh,
}: {
  streamer?: boolean;
  navigation: ReactNode;
  children: ReactNode;
  now: number;
  count?: number;
  offline: boolean;
  refresh: () => void;
}) {
  return (
    <div className={streamer ? "live" : "lobby"}>
      <header>
        <div className="wrap top">
          <h1>
            <img src="/favicon.svg" alt="" />
            야생 스터디룸
          </h1>
          <nav>{navigation}</nav>
        </div>
      </header>
      <main className="wrap">
        <Banner now={now} count={count} />
        {offline && (
          <div className="offline" role="alert">
            서버 연결이 끊겼어요. 좌석 현황을 다시 확인해 주세요.<button onClick={refresh}>새로고침</button>
          </div>
        )}
        <div className="kiosk">{children}</div>
      </main>
    </div>
  );
}
