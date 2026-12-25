import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  DoorOpen,
  Maximize,
  Minimize,
  MonitorPlay,
  ReceiptText,
  UsersRound,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { CAPACITY, DURATIONS, type Receipt } from "../lib/room";
import { Pixel } from "./art";
import { clock, countdown, dateText, duration, pad, timeText } from "./time";
import { History, Modal, Ticket } from "./receipts";
import { useRoom } from "./use-room";
import "./style.css";

const live = location.pathname.replace(/\/$/, "") === "/live";
const seats = Array.from({ length: CAPACITY }, (_, i) => i + 1);
const roomUrl = location.origin + "/";

function Digits({ text }: { text: string }) {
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
  const [full, setFull] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const update = () => setFull(Boolean(document.fullscreenElement));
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
      {document.fullscreenEnabled && (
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

function SeatMap({
  occupied,
  selected,
  onSelect,
  locked,
}: {
  occupied?: number[];
  selected?: number;
  onSelect: (seat: number) => void;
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
          {!live && (
            <span>
              <i className="chosen" />
              선택
            </span>
          )}
          <span>
            <i className="taken" />
            이용 중
          </span>
        </div>
      </div>
      <div className="seats">
        {seats.map((seat) => {
          const chosen = seat === selected;
          const taken = !chosen && occupied?.includes(seat);
          const label = pad(seat) + "번 좌석";
          return (
            <button
              key={seat}
              className={`desk ${chosen ? "chosen" : taken ? "taken" : ""}`}
              aria-label={label + (taken ? ", 이용 중" : "")}
              aria-pressed={chosen}
              disabled={locked || taken || !occupied}
              onClick={() => onSelect(seat)}
            >
              <span>
                {pad(seat)}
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

function LivePanel() {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(roomUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("입장 링크", roomUrl);
    }
  }
  return (
    <aside className="panel invite">
      <h2>
        <UsersRound />
        함께 공부해요
      </h2>
      <QRCodeSVG
        value={roomUrl}
        size={202}
        level="M"
        marginSize={3}
        fgColor="#282441"
        title="스터디룸 입장 QR 코드"
      />
      <p>
        QR 코드를 스캔하고
        <br />
        빈자리를 선택해 주세요.
      </p>
      <button className="secondary" onClick={copy}>
        {copied ? (
          <>
            <Check size={17} />
            링크 복사 완료
          </>
        ) : (
          <>
            {location.host}
            <Copy size={17} />
          </>
        )}
      </button>
    </aside>
  );
}

type Popup = "history" | "guest" | "leave" | Receipt;
function App() {
  const { room, now, offline, busy, refresh, change } = useRoom();
  const [seat, setSeat] = useState<number>();
  const [minutes, setMinutes] = useState<number>(60);
  const [popup, setPopup] = useState<Popup>();
  const [message, setMessage] = useState("");
  const [showSeatHint, setShowSeatHint] = useState(false);
  const active = room?.active;
  const last = useRef<Receipt | null>(null);
  const selected = !live ? (active?.seat ?? seat) : undefined;
  const close = () => setPopup(undefined);

  useEffect(() => {
    if (live || !room) return;
    const previous = last.current;
    if (previous && !room.active) {
      if (previous.endsAt <= room.now) {
        setMessage("이용 시간이 끝났어요. 영수증에 공부 시간을 기록했어요.");
        setPopup((p) => (p === "history" ? p : previous));
      } else {
        setPopup((p) =>
          p === "leave" || (typeof p === "object" && p.id === previous.id && p.leftAt === null)
            ? undefined
            : p,
        );
      }
    }
    last.current = room.active;
    if (room.active) setSeat(undefined);
    else if (seat && room.occupied.includes(seat)) {
      setSeat(undefined);
      setMessage("선택한 좌석에 다른 분이 입실했어요. 다른 자리를 골라 주세요.");
    }
  }, [room, seat]);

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
      document.querySelector<HTMLElement>(".desk:enabled")?.focus();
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
  async function leave(receipt: Receipt) {
    try {
      const state = await change("DELETE", { id: receipt.id });
      setPopup({ ...receipt, leftAt: state.now });
    } catch (e) {
      close();
      setMessage(
        e instanceof TypeError ? "퇴실 여부를 확인 중이에요. 잠시만 기다려 주세요." : (e as Error).message,
      );
    }
  }
  const full = room?.occupied.length === CAPACITY;
  return (
    <div className={live ? "live" : "lobby"}>
      <header>
        <div className="wrap top">
          <h1>
            <img src="/favicon.svg" alt="" />
            WildWebCam
          </h1>
          <nav>
            {live ? (
              <a href="/" className="nav-item">
                <X />
                방송 모드 종료
              </a>
            ) : (
              <>
                <a href="/live" className="nav-item broadcast" title="방송 모드" aria-label="방송 모드">
                  <MonitorPlay />
                  <span>방송 모드</span>
                </a>
                <button className="nav-item" onClick={() => setPopup("history")} disabled={!room}>
                  <ReceiptText />내 영수증
                </button>
                <button className="guest" aria-label="게스트 정보" onClick={() => setPopup("guest")}>
                  <span className="avatar">
                    <Pixel name="cat" />
                  </span>
                  <span>게스트 {room?.guest ?? "····"}</span>
                  <ChevronDown size={15} />
                </button>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="wrap">
        <Banner now={now} count={room?.occupied.length} />
        {offline && (
          <div className="offline" role="alert">
            서버 연결이 끊겼어요. 좌석 현황을 다시 확인해 주세요.<button onClick={refresh}>새로고침</button>
          </div>
        )}
        <div className="kiosk">
          <SeatMap
            occupied={room?.occupied}
            selected={selected}
            onSelect={choose}
            locked={live || busy || !!active || offline}
          />
          {live ? (
            <LivePanel />
          ) : active ? (
            <aside className="panel controls studying">
              <h2>
                <Pixel name="clock" />
                공부 중
              </h2>
              <div className="remaining">
                <p>남은 시간</p>
                <Digits text={countdown(active.endsAt - now)} />
                <progress max={active.minutes * 60000} value={Math.max(0, now - active.startedAt)} />
              </div>
              <dl className="summary">
                <div>
                  <dt>내 좌석</dt>
                  <dd className="accent">{pad(active.seat)}번</dd>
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
                  <button
                    key={n}
                    aria-pressed={n === minutes}
                    disabled={busy}
                    onClick={() => setMinutes(n)}
                  >
                    {n === 90 ? "90분" : duration(n)}
                  </button>
                ))}
              </div>
              <dl className="summary">
                <div>
                  <dt>선택 좌석</dt>
                  <dd className={seat ? "accent" : full ? "hint full" : showSeatHint ? "required" : "hint"}>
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
        </div>
      </main>
      {message && !live && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      {popup === "history" && <History now={now} active={active} close={close} />}
      {popup === "guest" && (
        <Modal label="게스트 정보" close={close}>
          <h2>
            <Pixel name="cat" />
            게스트 {room?.guest}
          </h2>
          <p>회원가입 없이 바로 입실할 수 있어요. 입실할 때마다 내 영수증에 공부 기록이 쌓여요.</p>
          <p>
            게스트 번호는 표시용이에요. 다른 기기나 브라우저에서는 기록을 볼 수 없고, 쿠키를 삭제하거나
            만료되면 복구할 수 없어요.
          </p>
          <button className="secondary" disabled={!room} onClick={() => setPopup("history")}>
            <ReceiptText size={18} />내 영수증 보기
          </button>
        </Modal>
      )}
      {popup === "leave" && active && (
        <Modal label="퇴실 확인" close={close}>
          <h2>{pad(active.seat)}번 좌석에서 퇴실할까요?</h2>
          <p>지금까지의 공부 시간이 영수증에 기록되고, 다른 사람이 이 자리를 이용할 수 있어요.</p>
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
      {typeof popup === "object" && <Ticket receipt={popup} now={now} close={close} />}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
