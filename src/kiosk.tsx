"use client";

import Link from "next/link";
import { WhiteNoiseButton } from "./white-noise";
import { RankingDialog } from "./rankings";
import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ClockPlus,
  Coffee,
  DoorOpen,
  Heart,
  MessageCircle,
  Pencil,
  ReceiptText,
  Trophy,
} from "lucide-react";
import { Digits, RoomLayout, SeatMap } from "./room-layout";
import {
  CAPACITY,
  VIP_SEATS,
  DURATIONS,
  MAX_VISIT_MINUTES,
  type Receipt,
  type SeatInfo,
  type SeatSnapshot,
  visitTimes,
} from "../lib/room";
import { Pixel } from "./art";
import { countdown, duration, elapsedClock, pad, timeText } from "./time";
import { History, Modal, Ticket } from "./receipts";
import { request, useRoom } from "./use-room";
import { GuestProfile } from "./devices";
import { SeatMenu, Inbox } from "./seat-actions";
import { SeatExtension } from "./seat-extension";
import { StatusEditor } from "./status-editor";

type Popup = "ranking" | "history" | "guest" | "leave" | "inbox" | "status" | "extend" | Receipt;
export default function Kiosk({ initial }: { initial: SeatSnapshot }) {
  const {
    room,
    seats: occupants,
    todayUsers,
    now,
    offline,
    busy,
    refresh,
    change,
  } = useRoom(false, initial);
  const [target, setTarget] = useState<SeatInfo>();
  const lastCheer = useRef<string | undefined>(undefined);
  const [seat, setSeat] = useState<number>();
  const [minutes, setMinutes] = useState<number>(60);
  const [popup, setPopup] = useState<Popup>();
  const [message, setMessage] = useState("");
  const [showSeatHint, setShowSeatHint] = useState(false);
  const active = room?.active;
  const times = active && visitTimes(active, now);
  const resting = active?.restStartedAt != null;
  const remaining = active ? active.endsAt - now : 0;
  const canExtend = active && remaining > 0 && active.minutes < MAX_VISIT_MINUTES;
  const myStatus = active && occupants?.find((info) => info.seat === active.seat)?.status;
  const currentTarget = target && occupants?.find((info) => info.visit === target.visit);
  const last = useRef<Receipt | null>(null);
  const selected = active?.seat ?? seat;
  const vipSelected = seat != null && VIP_SEATS.includes(seat);
  const close = () => setPopup(undefined);

  useEffect(() => {
    if (!room) return;
    const newest = room.cheers[0]?.id;
    if (newest && newest !== lastCheer.current && last.current?.id === room.active?.id) {
      setMessage("새 응원이 도착했어요! 받은 응원에서 확인해 보세요.");
    }
    lastCheer.current = newest;
    const previous = last.current;
    // Discard a preview if another device changes the visit or its deadline.
    if (previous && (previous.id !== room.active?.id || previous.endsAt !== room.active.endsAt)) {
      setPopup((p) => (p === "extend" ? undefined : p));
    }
    if (previous && previous.id !== room.active?.id) {
      setPopup((p) => (p === "status" ? undefined : p));
    }
    if (previous && !room.active) {
      setTarget(undefined);
      setPopup((p) => (p === "inbox" ? undefined : p));
      if (previous.endsAt <= room.now) {
        setMessage("이용 시간이 끝났어요. 영수증에 공부 시간을 기록했어요.");
        setPopup((p) => (p === "history" ? p : previous));
      } else {
        setPopup((p) => (p === "leave" ? undefined : p));
      }
    }
    last.current = room.active;
    if (room.active) setSeat(undefined);
    else if (!busy && seat && occupants?.some((s) => s.seat === seat)) {
      setSeat(undefined);
      setMessage("선택한 좌석에 다른 분이 입실했어요. 다른 자리를 골라 주세요.");
    }
  }, [room, seat, occupants, busy]);

  // Another device may have checked out while this ticket was open, even
  // if this tab only reconnects after the scheduled end.
  const endedId =
    typeof popup === "object" && popup.leftAt === null && popup.id !== active?.id ? popup.id : null;
  useEffect(() => {
    if (!endedId) return;
    let ignore = false;
    request<{ receipt: Receipt }>("/api/verify/" + encodeURIComponent(endedId))
      .then(({ receipt }) => {
        if (!ignore) setPopup(receipt);
      })
      .catch(() => {
        if (ignore) return;
        setPopup(undefined);
        setMessage("퇴실 기록을 불러오지 못했어요. 공부 이용 내역에서 다시 확인해 주세요.");
      });
    return () => {
      ignore = true;
    };
  }, [endedId]);

  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 4500);
    return () => clearTimeout(timer);
  }, [message]);

  function choose(n: number) {
    setShowSeatHint(false);
    setMessage("");
    setSeat(seat === n ? undefined : n);
    if (seat !== n && window.matchMedia("(max-width: 930px)").matches) {
      document.querySelector(".enter")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
  async function enter() {
    if (!seat) {
      setShowSeatHint(true);
      setMessage("먼저 빈 좌석을 선택해 주세요.");
      document.querySelector<HTMLElement>(".desk:enabled:not(.taken)")?.focus();
      return;
    }
    try {
      const state = await change("POST", { seat, minutes });
      if (state.active) setPopup(state.active);
    } catch (e) {
      setMessage(
        e instanceof TypeError ? "입실 여부를 확인 중이에요. 잠시만 기다려 주세요." : (e as Error).message,
      );
    }
  }
  async function switchMode() {
    if (!active || busy || offline || remaining <= 0) return;
    const mode = resting ? "study" : "rest";
    try {
      await change("PATCH", { id: active.id, mode, expectedRevision: active.modeRevision });
    } catch (e) {
      setMessage(
        e instanceof TypeError || e instanceof DOMException
          ? "연결을 확인한 뒤 현재 모드를 확인해 주세요."
          : (e as Error).message,
      );
    }
  }
  async function extend(minutes: number) {
    if (!canExtend || busy || offline) return;
    try {
      const result = await change("PATCH", { id: active.id, expectedEndsAt: active.endsAt, minutes });
      if (result.active) {
        const until = timeText(result.active.endsAt, active.startedAt);
        setMessage(`${duration(minutes)} 연장했어요. 퇴실 예정: ${until}`);
      }
    } catch (e) {
      setMessage(
        e instanceof TypeError || e instanceof DOMException
          ? "연장 여부를 확인 중이에요. 퇴실 예정 시간을 확인해 주세요."
          : (e as Error).message,
      );
    } finally {
      setPopup((p) => (p === "extend" ? undefined : p));
    }
  }
  async function leave(receipt: Receipt) {
    try {
      const state = await change("DELETE", { id: receipt.id });
      setPopup(state.checkedOut ?? { ...receipt, leftAt: state.now });
    } catch (e) {
      close();
      setMessage(
        e instanceof TypeError ? "퇴실 여부를 확인 중이에요. 잠시만 기다려 주세요." : (e as Error).message,
      );
    }
  }
  const full = occupants?.length === CAPACITY;
  return (
    <>
      <RoomLayout
        offline={offline}
        refresh={refresh}
        navigation={
          <>
            <button className="nav-item" aria-haspopup="dialog" onClick={() => setPopup("ranking")} disabled={!room}>
              <Trophy aria-hidden="true" />랭킹
            </button>
            <WhiteNoiseButton />
            <Link
              prefetch={false}
              href="/pomodoro"
              className="nav-item pom-link"
              aria-label="뽀모도로 타이머"
              title="뽀모도로 타이머"
            >
              <Pixel name="tomato" />
              <span>뽀모도로</span>
            </Link>
            <button className="nav-item" onClick={() => setPopup("history")} disabled={!room}>
              <ReceiptText />공부 이용 내역
            </button>
            <button
              className="guest"
              aria-label="게스트 정보"
              disabled={!room}
              onClick={() => setPopup("guest")}
            >
              <span className="avatar">
                <Pixel name="cat" />
              </span>
              <span>게스트 {room?.guest ?? "····"}</span>
              <ChevronDown size={15} />
            </button>
          </>
        }
      >
        <SeatMap
          occupied={occupants}
          todayUsers={todayUsers}
          now={now}
          mine={active?.seat}
          onEditStatus={() => setPopup("status")}
          onVisit={setTarget}
          selected={selected}
          onSelect={choose}
          locked={busy || offline || !room}
        />
        {active && times ? (
          <aside
            className="panel controls studying"
            data-urgency={remaining <= 60_000 ? "critical" : remaining <= 10 * 60_000 ? "soon" : undefined}
          >
            <div className="study-head">
              <h2>
                <Pixel name="clock" />
                {resting ? "휴식 중" : "공부 중"}
              </h2>
              <button
                className="inbox"
                onClick={() => {
                  setMessage("");
                  setPopup("inbox");
                }}
              >
                <Heart size={16} fill={room.cheers.length ? "currentColor" : "none"} />
                받은 응원 {room.cheers.length}
              </button>
            </div>
            <div className="remaining">
              <Digits text={countdown(remaining)} />
              <progress max={active.minutes * 60000} value={Math.max(0, now - active.startedAt)} />
            </div>
            <div className="study-modes" role="group" aria-label="공부 및 휴식 모드">
              <span className="study">
                공부 <strong>{elapsedClock(times.study)}</strong>
              </span>
              <span className="rest">
                휴식 <strong>{elapsedClock(times.rest)}</strong>
              </span>
              <button
                className={resting ? "secondary study" : "secondary rest"}
                disabled={busy || offline || remaining <= 0}
                onClick={switchMode}
              >
                {resting ? <BookOpen size={18} /> : <Coffee size={18} />}
                {resting ? "공부모드 전환" : "휴식모드 전환"}
              </button>
            </div>
            <dl className="summary">
              <div>
                <dt>내 좌석</dt>
                <dd className={active.edition === "gold" ? "vip-label" : "accent"}>
                  {active.edition === "gold" && "VIP석 "}{pad(active.seat)}번
                </dd>
              </div>
              <div>
                <dt>입실 시간</dt>
                <dd>{timeText(active.startedAt)}</dd>
              </div>
              <div>
                <dt>퇴실 예정</dt>
                <dd>{timeText(active.endsAt, active.startedAt)}</dd>
              </div>
            </dl>
            {canExtend ? (
              <div className="extension">
                {remaining <= 5 * 60_000 && (
                  <p role="status">곧 이용 시간이 종료돼요. 더 공부하시겠어요?</p>
                )}
                <button
                  className="secondary extend-open"
                  aria-haspopup="dialog"
                  disabled={busy || offline}
                  onClick={() => setPopup("extend")}
                >
                  <ClockPlus size={18} />
                  시간 연장
                </button>
              </div>
            ) : (
              <p className="extension-limit" role="status">
                {remaining <= 0
                  ? "이용 시간이 끝났어요. 퇴실 기록을 확인 중이에요."
                  : "최대 이용 시간인 12시간까지 연장했어요."}
              </p>
            )}
            <button
              className="status-edit"
              aria-label="상태메시지 설정"
              aria-haspopup="dialog"
              disabled={busy || offline}
              onClick={() => setPopup("status")}
            >
              <MessageCircle size={19} />
              <bdi>{myStatus || "상태메시지 설정"}</bdi>
              <Pencil size={15} />
            </button>
            <div className="dialog-actions">
              <button className="secondary" onClick={() => setPopup(active)}>
                <ReceiptText size={18} />
                영수증
              </button>
              <button className="primary" disabled={busy || offline} onClick={() => setPopup("leave")}>
                퇴실하기
              </button>
            </div>
          </aside>
        ) : (
          <aside className="panel controls">
            <h2>
              <Pixel name="clock" />
              이용 시간 선택
            </h2>
            <div className="choices">
              {DURATIONS.map((n) => (
                <button key={n} aria-pressed={n === minutes} disabled={busy} onClick={() => setMinutes(n)}>
                  {n === 90 ? "90분" : duration(n)}
                </button>
              ))}
            </div>
            <dl className="summary">
              <div>
                <dt>선택 좌석</dt>
                <dd className={seat ? "accent" : full ? "hint full" : showSeatHint ? "required" : "hint"}>
                  {vipSelected && <span className="vip-label">VIP석 </span>}
                  {seat ? pad(seat) + "번" : full ? "만석이에요" : "좌석을 선택해 주세요"}
                </dd>
              </div>
              <div>
                <dt>이용 시간</dt>
                <dd>{duration(minutes)}</dd>
              </div>
              <div>
                <dt>퇴실 예정</dt>
                <dd>{timeText(now + minutes * 60000, now)}</dd>
              </div>
            </dl>
            <button className="primary enter" disabled={!room || offline || busy || full} onClick={enter}>
              <DoorOpen />
              {busy ? "입실 중…" : full ? "빈자리가 없어요" : "입실하기"}
            </button>
          </aside>
        )}
      </RoomLayout>
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      {popup === "ranking" && <RankingDialog close={close} />}
      {popup === "history" && <History now={now} active={active} close={close} />}
      {popup === "guest" && room && (
        <GuestProfile guest={room.guest} close={close} history={() => setPopup("history")} />
      )}
      {target && !popup && (
        <SeatMenu
          target={currentTarget ?? target}
          now={now}
          valid={!!currentTarget}
          close={() => setTarget(undefined)}
          done={(text) => {
            setTarget(undefined);
            setMessage(text);
          }}
        />
      )}
      {popup === "inbox" && active && <Inbox cheers={room.cheers} close={close} />}
      {popup === "extend" && canExtend && (
        <SeatExtension receipt={active} busy={busy} offline={offline} close={close} extend={extend} />
      )}
      {popup === "status" && active && (
        <StatusEditor
          key={active.id}
          status={myStatus ?? ""}
          close={close}
          busy={busy}
          save={async (message) => {
            await change("POST", { id: active.id, message }, "/api/status");
            setPopup((p) => (p === "status" ? undefined : p));
            setMessage(message ? "좌석에 공부 상태를 표시했어요." : "공부 상태를 삭제했어요.");
          }}
        />
      )}
      {popup === "leave" && active && (
        <Modal label="퇴실 확인" kind="leave-dialog" close={close}>
          <h2>{pad(active.seat)}번 좌석에서 퇴실할까요?</h2>
          <div className="dialog-actions">
            <button className="secondary" onClick={close}>
              계속 공부하기
            </button>
            <button className="primary" disabled={busy} onClick={() => leave(active)}>
              퇴실하기
            </button>
          </div>
        </Modal>
      )}
      {typeof popup === "object" && (
        <Ticket receipt={active?.id === popup.id ? active : popup} now={now} close={close} />
      )}
    </>
  );
}
