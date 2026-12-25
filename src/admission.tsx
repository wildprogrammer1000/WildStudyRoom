import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, DoorOpen } from "lucide-react";
import { CAPACITY, DURATIONS, VIP_SEATS, type SeatInfo } from "../lib/room";
import { Pixel } from "./art";
import { FullscreenButton } from "./fullscreen";
import { Attendance, Digits, SeatMap } from "./room-layout";
import { dateText, duration, pad, timeText, weekday } from "./time";

type Availability = {
  occupied?: SeatInfo[];
  todayUsers?: number;
  now: number;
  locked: boolean;
};

export type FirstStep = "time" | "seat";

export function KioskHome({
  occupied,
  todayUsers,
  now,
  locked,
  start,
  history,
}: Availability & { start: (step: FirstStep) => void; history: () => void }) {
  const free = occupied && CAPACITY - occupied.length;
  return (
    <section className="admission kiosk-home" aria-label="스터디카페 키오스크">
      <div className="panel lobby-display">
        <div className="lobby-window">
          <div className="lobby-date">
            {dateText(now)} {weekday(now)}요일
          </div>
          <time dateTime={new Date(now).toISOString()}>
            <Digits text={timeText(now) + ":" + pad(new Date(now).getUTCSeconds())} />
          </time>
          <FullscreenButton />
        </div>
        <div className="lobby-stats">
          <div className="availability">
            <Pixel name="seat" />
            이용 가능
            <span>
              <strong>{free ?? "–"}</strong> / {CAPACITY}석
            </span>
          </div>
          <Attendance todayUsers={todayUsers} current={occupied?.length} />
        </div>
      </div>
      <div className="lobby-actions">
        <button className="enter" disabled={locked || !free} onClick={() => start("time")}>
          <Pixel name="door" />
          {free === 0 ? "현재 만석" : "입실하기"}
          <ArrowRight />
        </button>
        <button onClick={() => start("seat")}>
          <Pixel name="seat" />
          좌석 현황
          <ChevronRight />
        </button>
        <button onClick={history} disabled={locked}>
          <Pixel name="ticket" />
          이용내역
          <ChevronRight />
        </button>
      </div>
    </section>
  );
}

const labels = { time: "이용 시간", seat: "좌석 선택", confirm: "입실 확인" };
type Step = keyof typeof labels;

export function Admission({
  first,
  occupied,
  todayUsers,
  now,
  locked,
  busy,
  onVisit,
  enter,
  home,
  notify,
}: Availability & {
  first: FirstStep;
  busy: boolean;
  onVisit: (info: SeatInfo) => void;
  enter: (seat: number, minutes: number) => void;
  home: () => void;
  notify: (message: string) => void;
}) {
  const steps: Step[] = [first, first === "time" ? "seat" : "time", "confirm"];
  const [step, setStep] = useState<Step>(first);
  const [minutes, setMinutes] = useState<number>();
  const [seat, setSeat] = useState<number>();
  const panel = useRef<HTMLElement>(null);
  const index = steps.indexOf(step);
  const taken = !!seat && occupied?.some((item) => item.seat === seat);
  const vip = seat && VIP_SEATS.includes(seat);
  const seatLabel = seat && (vip ? "VIP석 " : "") + pad(seat) + "번";
  const full = occupied?.length === CAPACITY;

  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [step]);

  useEffect(() => {
    if (!taken || busy) return;
    setSeat(undefined);
    if (step === "confirm" || first === "seat") setStep("seat");
    notify("선택한 좌석에 다른 분이 입실했어요. 다른 자리를 골라 주세요.");
  }, [taken, busy, notify, step, first]);

  function previous() {
    if (index === 0) home();
    else setStep(steps[index - 1]);
  }

  const back = (
    <button className="secondary" onClick={previous} disabled={busy}>
      <ChevronLeft size={19} />
      이전
    </button>
  );
  return (
    <section className="admission admission-steps" tabIndex={-1} aria-label={labels[step]} ref={panel}>
      <ol className="admission-progress" aria-label="입실 순서">
        {steps.map((name, i) => (
          <li
            key={name}
            aria-current={i === index ? "step" : undefined}
            className={i < index ? "done" : ""}
          >
            <span>{i < index ? <Check size={16} strokeWidth={3} /> : i + 1}</span>
            {labels[name]}
          </li>
        ))}
      </ol>
      {step === "time" && (
        <div className="panel duration-panel">
          <h2>얼마나 공부할까요?</h2>
          {first === "seat" && <p>{seatLabel} 좌석</p>}
          <div className="duration-grid">
            {DURATIONS.map((n) => (
              <button
                key={n}
                aria-pressed={n === minutes}
                disabled={locked || full}
                onClick={() => {
                  setMinutes(n);
                  setStep(steps[index + 1]);
                }}
              >
                <span>{n === 90 ? "90분" : duration(n)}</span>
                <small aria-hidden="true">{timeText(now + n * 60000, now)} 퇴실</small>
              </button>
            ))}
          </div>
          {full && <p role="status">현재 만석이에요.</p>}
          {back}
        </div>
      )}
      {step === "seat" && (
        <>
          <SeatMap
            occupied={occupied}
            todayUsers={todayUsers}
            now={now}
            locked={locked}
            selected={seat}
            onSelect={(n) => {
              notify("");
              setSeat(n === seat ? undefined : n);
            }}
            onVisit={onVisit}
          />
          <div className="admission-actions seat-actions">
            {back}
            <div aria-live="polite">
              <strong className={vip ? "vip-label" : ""}>
                {full ? "현재 만석" : seatLabel || "좌석을 선택해 주세요"}
              </strong>
              {minutes && (
                <span>
                  {duration(minutes)} · {timeText(now + minutes * 60000, now)} 퇴실
                </span>
              )}
            </div>
            <button
              className="primary"
              disabled={!seat || taken || locked}
              onClick={() => setStep(steps[index + 1])}
            >
              {first === "seat" ? "시간 선택" : "선택 완료"}
              <ChevronRight size={18} />
            </button>
          </div>
        </>
      )}
      {step === "confirm" && seat && minutes && (
        <div className="panel confirm-panel">
          <h2>이대로 입실할까요?</h2>
          <div className={vip ? "seat-preview vip-label" : "seat-preview"}>
            <Pixel name={vip ? "crown" : "seat"} />
            {seatLabel} 좌석
          </div>
          <dl>
            <div>
              <dt>이용 시간</dt>
              <dd>{duration(minutes)}</dd>
            </div>
            <div>
              <dt>입실 시간</dt>
              <dd>{timeText(now)}</dd>
            </div>
            <div>
              <dt>퇴실 예정</dt>
              <dd>{timeText(now + minutes * 60000, now)}</dd>
            </div>
          </dl>
          <div className="admission-actions">
            {back}
            <button className="primary" disabled={locked || taken} onClick={() => enter(seat, minutes)}>
              <DoorOpen size={20} />
              {busy ? "입실 중…" : "입실하기"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
