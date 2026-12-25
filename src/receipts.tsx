import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Check, Copy, Download, ReceiptText, X } from "lucide-react";
import { StudyChart } from "./study-chart";
import { visitTimes, HISTORY_PAGE_SIZE, type HistoryPage, type Receipt } from "../lib/room";
import { QRCodeSVG } from "qrcode.react";
import { saveReceipt, ticketData, verificationUrl } from "./save-receipt";
import { Pixel } from "./art";
import { dateText, elapsed, pad, timeText } from "./time";
import { request } from "./use-room";

export function Modal({
  label,
  close,
  children,
  kind = "",
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  kind?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Close before React removes the dialog so the browser restores focus to its opener.
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={kind}
      ref={ref}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-content">
        <button className="close" aria-label="닫기" onClick={close}>
          <X size={21} />
        </button>
        {children}
      </div>
    </dialog>
  );
}

// A soft paper-feed sound, only for a newly issued ticket. Audio is optional.
export function playTicketFeed() {
  let audio: AudioContext | undefined;
  try {
    const context = new AudioContext();
    audio = context;
    const paper = context.createBuffer(1, Math.floor(context.sampleRate * 0.46), context.sampleRate);
    const samples = paper.getChannelData(0);
    let noise = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / context.sampleRate;
      noise = 0.72 * noise + 0.28 * (Math.random() * 2 - 1);
      const roller = Math.exp(-120 * (t % 0.032));
      samples[i] = noise * (0.028 + 0.12 * roller) * Math.min(1, (0.46 - t) * 30);
    }
    const source = context.createBufferSource();
    source.buffer = paper;
    source.connect(context.destination);
    // Close even if autoplay policy leaves the context suspended.
    window.setTimeout(() => void context.close().catch(() => {}), 800);
    source.start();
  } catch {
    void audio?.close().catch(() => {});
  }
}

export function Ticket({
  receipt,
  now,
  close,
  back,
  issuing = false,
}: {
  receipt: Receipt;
  now: number;
  close: () => void;
  back?: () => void;
  issuing?: boolean;
}) {
  const [error, setError] = useState("");
  const { ticket: code, fields, summary, gold, subtitle, editionLabel } = ticketData(receipt, now);
  const url = verificationUrl(receipt.id);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt("인증 링크를 복사하세요.", url);
    }
  }
  return (
    <Modal
      kind={`ticket-dialog${gold ? " gold" : ""}${issuing ? " issuing" : ""}`}
      label="스터디 티켓"
      close={close}
    >
      {back && (
        <button className="back" onClick={back} aria-label="목록으로">
          <ArrowLeft size={21} />
        </button>
      )}
      <div className="paper">
        <Pixel name={gold ? "crown" : "cat"} />
        <h2>야생</h2>
        <div className="subtitle">{subtitle}</div>
        {editionLabel && <div className="subtitle edition-label">{editionLabel}</div>}
        {summary && <StudyChart summary={summary} />}
        <dl>
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={label === "좌석 번호" || label === "공부 시간" ? "accent" : ""}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="receipt-qr">
          <a
            className="receipt-code"
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label="스터디 티켓 확인 (새 창)"
          >
            <QRCodeSVG
              value={url}
              level="M"
              size={135}
              marginSize={4}
              bgColor="#fffefa"
              fgColor="#292746"
            />
          </a>
          <div>
            <strong>스터디 티켓 확인</strong>
            <code>NO. {code}</code>
            <button className="copy-verification" onClick={copyUrl} aria-live="polite">
              {copied ? (
                <>
                  <Check size={16} /> 복사 완료
                </>
              ) : (
                <>
                  <Copy size={16} /> 인증 링크 복사
                </>
              )}
            </button>
          </div>
        </div>
      </div>
      <p className="public-note">QR과 링크로는 이 티켓 한 장만 볼 수 있어요.</p>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <button
          className="secondary"
          onClick={() =>
            saveReceipt(receipt, now).catch(() =>
              setError("이미지를 저장하지 못했어요. 다시 시도해 주세요."),
            )
          }
        >
          <Download size={18} />
          티켓 저장
        </button>
        <button className="primary" onClick={close}>
          확인
        </button>
      </div>
    </Modal>
  );
}

export function History({
  now,
  close,
  active,
}: {
  now: number;
  close: () => void;
  active?: Receipt | null;
}) {
  const [offset, setOffset] = useState(0);
  const [record, setRecord] = useState<Receipt>();
  const [page, setPage] = useState<HistoryPage>();
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let ignore = false;
    setPage(undefined);
    setFailure(false);
    request<HistoryPage>("/api/history?offset=" + offset)
      .then((data) => {
        if (!ignore) setPage(data);
      })
      .catch(() => {
        if (!ignore) setFailure(true);
      });
    return () => {
      ignore = true;
    };
  }, [offset, attempt, active?.id, active?.endsAt, active?.modeRevision]);
  if (record)
    return (
      <Ticket
        receipt={
          active?.id === record.id ? active : (page?.items.find((item) => item.id === record.id) ?? record)
        }
        now={now}
        close={close}
        back={() => setRecord(undefined)}
      />
    );
  const total =
    page &&
    page.totalMs +
      (active && active.restStartedAt == null ? Math.max(0, Math.min(now, active.endsAt) - page.now) : 0);
  return (
    <Modal kind="history" label="이용내역" close={close}>
      <h2>
        <ReceiptText />이용내역
      </h2>
      {failure ? (
        <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>
          다시 불러오기
        </button>
      ) : !page ? (
        <p>불러오는 중…</p>
      ) : (
        <>
          <div className="stats">
            <div>
              누적 순공시간<strong>{elapsed(total ?? 0)}</strong>
            </div>
            <div>
              모은 티켓<strong>{page.count}장</strong>
            </div>
          </div>
          {!page.count ? (
            <div className="empty">
              <img src="/favicon.svg" width="64" alt="" />
              <h3>첫 스터디 티켓을 모아 보세요</h3>
              <p>좌석을 고르고 입실하면 여기에 기록이 쌓여요.</p>
            </div>
          ) : (
            <div className="history-list">
              {page.items.map((item) => {
                const end = item.leftAt ?? item.endsAt;
                return (
                  <button key={item.id} onClick={() => setRecord(item)}>
                    <span className={item.edition === "gold" ? "number gold" : "number"}>
                      {item.edition === "gold" && <small>VIP석</small>}
                      {pad(item.seat)}번
                    </span>
                    <span className="record-date">
                      {dateText(item.startedAt)}
                      <small>
                        {timeText(item.startedAt)} – {timeText(end, item.startedAt)}
                      </small>
                    </span>
                    <strong>
                      {end > now
                        ? item.restStartedAt != null
                          ? "휴식 중"
                          : "공부 중"
                        : elapsed(visitTimes(item, now).study)}
                    </strong>
                    <ChevronRight size={16} />
                  </button>
                );
              })}
            </div>
          )}
          {page.count > HISTORY_PAGE_SIZE && (
            <div className="pages">
              <button
                aria-label="이전 페이지"
                disabled={!offset}
                onClick={() => setOffset(offset - HISTORY_PAGE_SIZE)}
              >
                <ChevronLeft />
              </button>
              {offset / HISTORY_PAGE_SIZE + 1} / {Math.ceil(page.count / HISTORY_PAGE_SIZE)}
              <button
                aria-label="다음 페이지"
                disabled={offset + HISTORY_PAGE_SIZE >= page.count}
                onClick={() => setOffset(offset + HISTORY_PAGE_SIZE)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </>
      )}
      <p className="footnote">
        다른 기기에서도 기록을 이어 보려면
        <br />
        게스트 메뉴에서 기기를 연결하거나 복구 QR을 저장하세요.
      </p>
    </Modal>
  );
}
