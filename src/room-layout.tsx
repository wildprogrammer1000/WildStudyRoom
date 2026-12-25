import { Navigation } from "./navigation";
import { Brand } from "./brand";
import type { ReactNode } from "react";
import { Check, DoorOpen, UsersRound } from "lucide-react";
import { CAPACITY, VIP_SEATS, type SeatInfo } from "../lib/room";
import { Pixel } from "./art";
import { FullscreenButton } from "./fullscreen";
import { pad, timeText } from "./time";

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

export function Attendance({ todayUsers, current }: { todayUsers?: number; current?: number }) {
  return (
    <div className="attendance" role="group" aria-label="이용자 현황">
      <span title="오늘 0시부터 이용한 사용자 수 (한국 시간, 중복 제외)">
        <UsersRound aria-hidden="true" />
        오늘 이용자 <strong>{todayUsers?.toLocaleString("ko-KR") ?? "–"}명</strong>
      </span>
      <span title="현재 입실 중인 사용자 수">
        <i aria-hidden="true" />
        현재 이용자 <strong>{current ?? "–"}명</strong>
      </span>
    </div>
  );
}

export function SeatMap({
  occupied,
  todayUsers,
  selected,
  now,
  mine,
  onEditStatus,
  onVisit,
  onSelect,
  locked,
  standalone = false,
}: {
  occupied?: SeatInfo[];
  todayUsers?: number;
  now: number;
  mine?: number;
  onEditStatus?: () => void;
  onVisit?: (info: SeatInfo) => void;
  selected?: number;
  onSelect?: (seat: number) => void;
  locked: boolean;
  standalone?: boolean;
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
          {!standalone && <FullscreenButton />}
        </div>
        <Attendance todayUsers={todayUsers} current={occupied?.length} />
        <div className="legend">
          <span>
            <i />
            이용 가능
          </span>
          <span className="vip-key">
            <Pixel name="crown" />
            VIP석
          </span>
          {(onSelect || mine != null) && (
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
      <div className={occupied?.some((info) => info.status) ? "seats with-status" : "seats"}>
        {seats.map((seat) => {
          const info = occupied?.find((item) => item.seat === seat);
          const chosen = seat === selected && (!info || seat === mine);
          const taken = Boolean(info && !chosen);
          const until = info ? timeText(info.endsAt, now) : "";
          const vip = VIP_SEATS.includes(seat);
          const label = pad(seat) + "번 좌석" + (vip ? ", VIP석 · 골드 스터디 티켓" : "");
          const edit = info && seat === mine ? onEditStatus : undefined;
          const action = edit
            ? "상태메시지 설정"
            : taken && onVisit
              ? "좌석 메뉴 · 응원 메시지 보내기"
              : undefined;
          return (
            <button
              key={seat}
              className={`desk ${vip ? "vip " : ""}${chosen ? "chosen" : taken ? "taken" : ""}`}
              aria-label={
                label +
                (info ? (chosen ? ", 내 좌석" : ", 이용 중") + ", " + until + " 퇴실 예정" : "") +
                (info?.status ? ", 공부 상태: " + info.status : "")
              }
              aria-haspopup={action ? "dialog" : undefined}
              title={[vip && "VIP석 · 골드 스터디 티켓", info?.status, action].filter(Boolean).join(" · ") || undefined}
              aria-pressed={chosen}
              disabled={locked || !occupied || (info ? !action : !!mine)}
              onClick={() => (edit ? edit() : info ? onVisit?.(info) : onSelect?.(seat))}
            >
              {info?.status && (
                <small className="seat-status">
                  <bdi>{info.status}</bdi>
                </small>
              )}
              <span className={info ? "in-use" : ""}>
                {vip && <Pixel name="crown" />}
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
  onHome,
  navigation,
  announcement,
  children,
  offline,
  refresh,
}: {
  streamer?: boolean;
  onHome?: () => void;
  navigation: ReactNode;
  announcement?: ReactNode;
  children: ReactNode;
  offline: boolean;
  refresh: () => void;
}) {
  return (
    <div className={streamer ? "live" : "lobby"}>
      <header>
        <div className="wrap top">
          <Brand onHome={onHome} />
          <Navigation>{navigation}</Navigation>
        </div>
      </header>
      {announcement}
      <main className="wrap">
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
