import { useEffect, useRef, useState } from "react";
import { ArrowRight, ClockPlus } from "lucide-react";
import { EXTENSION_MINUTES, MAX_VISIT_MINUTES, type Receipt } from "../lib/room";
import { Modal } from "./receipts";
import { duration, pad, timeText } from "./time";

export function SeatExtension({
  receipt,
  busy,
  offline,
  close,
  extend,
}: {
  receipt: Receipt;
  busy: boolean;
  offline: boolean;
  close: () => void;
  extend: (minutes: number) => Promise<void>;
}) {
  const [choice, setChoice] = useState<number>(EXTENSION_MINUTES[0]);
  const firstChoice = useRef<HTMLButtonElement>(null);
  const available = MAX_VISIT_MINUTES - receipt.minutes;
  const nextEnd = receipt.endsAt + choice * 60_000;

  useEffect(() => {
    firstChoice.current?.focus({ preventScroll: true });
  }, []);

  return (
    <Modal label="시간 연장" kind="extension-dialog" close={close}>
      <h2>
        <ClockPlus />
        시간 연장
      </h2>
      <p>{pad(receipt.seat)}번 좌석을 얼마나 더 이용할까요?</p>
      <div className="choices" role="group" aria-label="추가 시간">
        {EXTENSION_MINUTES.map((minutes, index) => (
          <button
            key={minutes}
            ref={index === 0 ? firstChoice : undefined}
            disabled={busy || minutes > available}
            aria-pressed={choice === minutes}
            onClick={() => setChoice(minutes)}
          >
            +{duration(minutes)}
          </button>
        ))}
      </div>
      <div className="extension-preview" aria-live="polite" aria-atomic="true">
        <div>
          기존 퇴실 예정
          <span>{timeText(receipt.endsAt, receipt.startedAt)}</span>
        </div>
        <ArrowRight size={20} aria-hidden="true" />
        <div>
          연장 후 퇴실
          <strong>{timeText(nextEnd, receipt.startedAt)}</strong>
        </div>
      </div>
      <small>
        {available < EXTENSION_MINUTES[EXTENSION_MINUTES.length - 1]
          ? `최대 12시간까지 ${duration(available)} 더 연장할 수 있어요.`
          : "입실 후 최대 12시간까지 이용할 수 있어요."}
      </small>
      {offline && (
        <p className="required" role="alert">
          연결이 복구되면 연장할 수 있어요.
        </p>
      )}
      <div className="dialog-actions">
        <button className="secondary" disabled={busy} onClick={close}>
          취소
        </button>
        <button
          className="primary"
          disabled={busy || offline || choice > available}
          onClick={() => extend(choice)}
        >
          {busy ? "연장 중…" : duration(choice) + " 연장하기"}
        </button>
      </div>
    </Modal>
  );
}
