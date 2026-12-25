import { useState } from "react";
import { MessageCircle, Trash2 } from "lucide-react";
import { STATUS_LIMIT, isValidStatus, normalizeStatus, statusLength } from "../lib/study-status";
import { Modal } from "./receipts";

const presets = ["열공 중 🔥", "잠깐 휴식 ☕", "문제 풀이 중"];

export function StatusEditor({
  status,
  busy,
  close,
  save,
}: {
  status: string;
  busy: boolean;
  close: () => void;
  save: (message: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(status);
  const [error, setError] = useState("");
  const message = normalizeStatus(draft);
  const count = statusLength(message);
  const valid = isValidStatus(draft);
  const canSave = !busy && valid && !!message && message !== status;

  function edit(value: string) {
    setDraft(value);
    setError("");
  }

  async function send(value: string) {
    setError("");
    try {
      await save(value);
    } catch (e) {
      setError(e instanceof TypeError ? "연결 상태를 확인해 주세요." : (e as Error).message);
    }
  }

  return (
    <Modal label="상태메시지 설정" kind="status-dialog" close={close}>
      <h2>
        <MessageCircle />
        상태메시지 설정
      </h2>
      <p id="status-info">
        퇴실 전까지 내 좌석 위에 말풍선으로 보여요. 방송 화면에도 공개되니 개인 정보는 적지 마세요.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (canSave) void send(message);
        }}
      >
        <div className="status-field">
          <input
            autoFocus
            aria-label="공부 상태 메시지"
            aria-describedby="status-info status-count"
            aria-invalid={!valid}
            autoComplete="off"
            placeholder="예: 영어 단어 암기 중"
            value={draft}
            maxLength={240}
            onChange={(e) => edit(e.target.value)}
          />
          <small id="status-count">
            {count} / {STATUS_LIMIT}
          </small>
        </div>
        <div className="suggestions">
          {presets.map((text) => (
            <button key={text} type="button" onClick={() => edit(text)}>
              {text}
            </button>
          ))}
        </div>
        {(!valid || error) && (
          <p className="required" role="alert">
            {error ||
              (count > STATUS_LIMIT
                ? `${STATUS_LIMIT}자 이내로 줄여 주세요.`
                : "표시할 수 있는 문자를 입력해 주세요.")}
          </p>
        )}
        <div className="dialog-actions">
          {status ? (
            <button
              className="secondary delete-status"
              type="button"
              disabled={busy}
              onClick={() => send("")}
            >
              <Trash2 size={16} />
              상태 삭제
            </button>
          ) : (
            <button className="secondary" type="button" onClick={close}>
              취소
            </button>
          )}
          <button className="primary" type="submit" disabled={!canSave}>
            저장하기
          </button>
        </div>
      </form>
    </Modal>
  );
}
