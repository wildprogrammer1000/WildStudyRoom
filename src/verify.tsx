"use client";

import { Brand } from "./brand";
import { useCallback, useEffect, useRef, useState } from "react";
import { BadgeCheck, DoorOpen, ReceiptText } from "lucide-react";
import type { Receipt } from "../lib/room";
import { StudyChart } from "./study-chart";
import { studySummary, ticketData } from "./save-receipt";
import { elapsed, elapsedClock } from "./time";
import { useRoom } from "./use-room";

type Verification = { receipt: Receipt; now: number };

// Mode switches trigger a room event, but the public map deliberately omits
// break data. Re-read only this shared ticket on snapshots, not on clock ticks.
function LiveStudy({ record, refresh }: { record: Verification; refresh: () => void }) {
  const { receipt } = record;
  const { seats, now, offline } = useRoom(true, { now: record.now });
  const clock = seats ? Math.max(now, record.now) : record.now;
  const expired = clock >= receipt.endsAt;
  useEffect(() => {
    if (seats || expired) refresh();
  }, [seats, expired, refresh]);

  return (
    <>
      {offline && <p role="status">실시간 연결 확인 중</p>}
      {receipt.restMs != null ? (
        <StudyChart summary={studySummary(receipt, clock)} />
      ) : (
        <div className="verify-time">
          <span>입실 후 경과 시간</span>
          <strong>{elapsedClock(Math.min(clock, receipt.endsAt) - receipt.startedAt)}</strong>
        </div>
      )}
    </>
  );
}

export function VerifyPage({ id, initial }: { id: string; initial: Verification | null }) {
  const [record, setRecord] = useState<Verification | undefined>(initial ?? undefined);
  const [error, setError] = useState("");
  const current = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    try {
      const response = await fetch("/api/verify/" + encodeURIComponent(id), {
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      });
      if (response.status === 404 || response.status === 400) {
        setError("해당 스터디 티켓을 찾을 수 없어요. QR 코드나 링크를 다시 확인해 주세요.");
        setRecord(undefined);
        return;
      }
      if (!response.ok) throw new Error();
      const next = await response.json();
      if (controller.signal.aborted) return;
      setRecord(next);
      setError("");
    } catch {
      if (!controller.signal.aborted) setError("기록을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      if (current.current === controller) current.current = null;
    }
  }, [id]);

  useEffect(() => {
    if (!initial) void refresh();
    return () => {
      current.current?.abort();
      current.current = null;
    };
  }, [initial, refresh]);

  const receipt = record?.receipt;
  const data = record && ticketData(record.receipt, record.now);
  const active = receipt && receipt.leftAt === null && receipt.endsAt > record.now;
  return (
    <main className="verify-page">
      <article className={data?.gold ? "verification gold" : "verification"}>
        <div className="verify-sky">
          <Brand />
          <p>{data?.editionLabel ?? "STUDY TICKET"}</p>
        </div>
        <div className="verify-content">
          {receipt && data && (
            <>
              <div className="verify-heading">
                <h2>
                  <BadgeCheck size={23} />
                  공부 기록 인증
                </h2>
                <span className={active ? "in-session" : ""}>
                  {error ? "확인 중" : active ? "이용 중" : "이용 완료"}
                </span>
              </div>
              {active ? (
                <LiveStudy record={record} refresh={refresh} />
              ) : data.summary ? (
                <StudyChart summary={data.summary} />
              ) : (
                <div className="verify-time">
                  <span>총 이용 시간</span>
                  <strong>{elapsed((receipt.leftAt ?? receipt.endsAt) - receipt.startedAt)}</strong>
                </div>
              )}
              <dl>
                {data.fields
                  .filter(([label]) => label !== "공부 시간")
                  .map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
              </dl>
              <div className="verify-footer">
                <code>NO. {data.ticket}</code>
                <span>한국 시간 기준</span>
              </div>
            </>
          )}
          {error ? (
            <div className="verify-message" role="alert">
              {!record && <ReceiptText size={38} />}
              <p>{error}</p>
              <button onClick={refresh}>다시 확인하기</button>
            </div>
          ) : !record ? (
            <p role="status">스터디 티켓을 확인하고 있어요.</p>
          ) : (
            <p className="verify-note">
              {data?.summary
                ? "순공시간은 이용자가 선택한 공부 모드의 합계예요."
                : "서버에 기록된 스터디카페 이용 시간이에요."}
              <br />
              실제 집중 시간을 측정한 값은 아니에요.
            </p>
          )}
          <a href="/" className="primary">
            <DoorOpen size={21} />
            스터디카페 입장하기
          </a>
        </div>
      </article>
    </main>
  );
}
