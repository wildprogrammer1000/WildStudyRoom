import { useState, type FormEvent } from "react";
import { ArrowLeft, ChevronRight, Heart, MessageCircleHeart, Send } from "lucide-react";
import type { Cheer, SeatInfo } from "../lib/room";
import { Modal } from "./receipts";
import { pad, timeText } from "./time";
import { request } from "./use-room";

const suggestions = ["오늘도 파이팅!", "끝까지 함께해요!", "잠깐 스트레칭 어때요?"];

type ActionProps = { target: SeatInfo; done: (message: string) => void };
function ComposeCheer({ target, done }: ActionProps) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const length = Array.from(value).length;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || !value.trim() || length > 60) return;
    setSending(true);
    setError("");
    try {
      await request("/api/cheers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seat: target.seat, visit: target.visit, message: value.trim() }),
      });
      done(pad(target.seat) + "번 좌석에 응원을 보냈어요!");
    } catch (e) {
      setError(e instanceof TypeError ? "연결 상태를 확인해 주세요." : (e as Error).message);
      setSending(false);
    }
  }
  return (
    <form onSubmit={submit} className="cheer-form">
      <label htmlFor="cheer">{pad(target.seat)}번 좌석에 보낼 메시지</label>
      <textarea
        id="cheer"
        autoFocus
        rows={3}
        placeholder="따뜻한 응원 한마디를 남겨 주세요."
        value={value}
        onChange={(e) =>
          setValue(
            Array.from(e.target.value.replace(/[\r\n]+/g, " "))
              .slice(0, 60)
              .join(""),
          )
        }
      />
      <small>{length} / 60</small>
      <div className="suggestions">
        {suggestions.map((text) => (
          <button key={text} type="button" onClick={() => setValue(text)}>
            {text}
          </button>
        ))}
      </div>
      <p>상대방만 볼 수 있어요. 공부 중이면 내 좌석 번호가, 아니면 사용자로 표시돼요.</p>
      {error && (
        <p className="required" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={!value.trim() || sending}>
        <Send size={18} />
        {sending ? "보내는 중…" : "보내기"}
      </button>
    </form>
  );
}

// Additional occupant actions only need their own panel and a menu entry here.
const actions = [
  { id: "cheer", label: "응원 메시지 보내기", icon: MessageCircleHeart, Panel: ComposeCheer },
];

export function SeatMenu({
  target,
  now,
  valid,
  close,
  done,
}: ActionProps & { now: number; valid: boolean; close: () => void }) {
  const [current, setCurrent] = useState<string>();
  const action = actions.find((a) => a.id === current);
  return (
    <Modal label="좌석 메뉴" close={close} kind="seat-dialog">
      {!valid ? (
        <>
          <h2>좌석 이용이 끝났어요</h2>
          <p>새로 입실한 분에게는 메시지를 전달하지 않아요.</p>
          <button className="secondary" onClick={close}>
            확인
          </button>
        </>
      ) : action ? (
        <>
          <h2>
            <button type="button" onClick={() => setCurrent(undefined)} aria-label="좌석 메뉴로">
              <ArrowLeft size={20} />
            </button>
            {action.label}
          </h2>
          <action.Panel target={target} done={done} />
        </>
      ) : (
        <>
          <h2>
            <span className="number">{pad(target.seat)}번</span> 공부 중
          </h2>
          {target.status && (
            <div className="menu-status">
              <bdi>{target.status}</bdi>
            </div>
          )}
          <p>{timeText(target.endsAt, now)} 퇴실 예정</p>
          {actions.map(({ id, label, icon: Icon }) => (
            <button key={id} className="action-line" onClick={() => setCurrent(id)}>
              <Icon size={23} />
              {label}
              <ChevronRight size={18} />
            </button>
          ))}
        </>
      )}
    </Modal>
  );
}

export function Inbox({ cheers, close }: { cheers: Cheer[]; close: () => void }) {
  return (
    <Modal label="받은 응원" close={close} kind="seat-dialog">
      <h2>
        <Heart size={22} />
        받은 응원
      </h2>
      <p>
        {cheers.length
          ? "이번 입실 중에 받은 최근 응원이에요. 퇴실 전까지만 볼 수 있어요."
          : "아직 받은 응원이 없어요. 다른 분의 좌석을 누르면 먼저 응원을 보낼 수 있어요."}
      </p>
      <div className="cheer-list">
        {cheers.map((item) => (
          <article key={item.id}>
            <div>
              <strong>{item.fromSeat ? pad(item.fromSeat) + "번 좌석" : "사용자"}</strong>
              <time>{timeText(item.sentAt)}</time>
            </div>
            <p dir="auto">{item.message}</p>
          </article>
        ))}
      </div>
    </Modal>
  );
}
