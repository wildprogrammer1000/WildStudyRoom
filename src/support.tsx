"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Inbox,
  Megaphone,
  MessageCircleQuestion,
  Plus,
} from "lucide-react";
import { BODY_LIMIT, PAGE_SIZE, TITLE_LIMIT, type Inquiry, type Notice, type Page } from "../lib/management";
import { Modal } from "./receipts";
import { dateText, timeText } from "./time";
import { request, useRoom } from "./use-room";

export function NoticeBar({ notices = [] }: { notices?: Notice[] }) {
  const [selected, select] = useState<number>();
  const active = notices.find((n) => n.id === selected);
  if (!notices.length) return null;
  return (
    <section className="notice-strip wrap" aria-label="공지사항">
      <button aria-expanded={!!active} onClick={() => select(active ? undefined : notices[0].id)}>
        <Megaphone size={17} />
        <b>공지</b>
        <span aria-live="polite">{notices[0].title}</span>
        {notices.length > 1 && <small>+{notices.length - 1}</small>}
        <ChevronDown size={17} />
      </button>
      {active && (
        <div>
          {notices.map((n) => (
            <details key={n.id} open={n.id === active.id}>
              <summary>
                {n.title} <time>{dateText(n.updatedAt)}</time>
              </summary>
              <p>{n.body}</p>
            </details>
          ))}
        </div>
      )}
    </section>
  );
}

export function PersonalNotices() {
  const { notices } = useRoom(true);
  return <NoticeBar notices={notices} />;
}

export function MessageFields({ item }: { item?: Pick<Inquiry, "title" | "body"> }) {
  return (
    <>
      <label>
        제목
        <input
          required
          name="title"
          maxLength={TITLE_LIMIT}
          defaultValue={item?.title}
          placeholder="제목을 입력해 주세요"
        />
      </label>
      <label>
        내용
        <textarea
          required
          name="body"
          rows={6}
          maxLength={BODY_LIMIT}
          defaultValue={item?.body}
          placeholder={`내용을 입력해 주세요 (최대 ${BODY_LIMIT}자)`}
        />
      </label>
    </>
  );
}

export function Pager({ page, count, go }: { page: number; count: number; go: (page: number) => void }) {
  const total = Math.max(1, Math.ceil(count / PAGE_SIZE));
  if (total === 1 && page === 1) return null;
  return (
    <div className="manage-pager">
      <button type="button" disabled={page <= 1} onClick={() => go(page - 1)}>
        이전
      </button>
      {page} / {total}
      <button type="button" disabled={page >= total} onClick={() => go(page + 1)}>
        다음
      </button>
    </div>
  );
}

export function Support({ close, revision }: { close: () => void; revision: number }) {
  const [page, go] = useState(1);
  const [list, setList] = useState<Page<Inquiry>>();
  const [mode, setMode] = useState<"list" | "write" | "view" | "delete">("list");
  const [id, select] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, refresh] = useState(0);
  const current = list?.items.find((item) => item.id === id);
  useEffect(() => {
    let ignore = false;
    request<Page<Inquiry>>("/api/inquiries?page=" + page)
      .then((data) => {
        if (!ignore) setList(data);
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [page, revision, reload]);
  function back() {
    setError("");
    select(undefined);
    setMode("list");
  }
  async function send(form?: HTMLFormElement) {
    setError("");
    setBusy(true);
    try {
      await request("/api/inquiries", {
        method: !form ? "DELETE" : id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...(form && Object.fromEntries(new FormData(form))) }),
      });
      back();
      go(1);
      refresh((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal label="문의하기" kind="support-dialog" close={close}>
      <h2>
        <MessageCircleQuestion size={22} />
        문의하기
      </h2>
      {mode === "list" ? (
        <>
          <button className="primary" onClick={() => setMode("write")}>
            <Plus size={18} />새 문의 작성
          </button>
          <h3>
            내 문의 <small>{list?.count ?? 0}</small>
          </h3>
          {!list && !error && <p>불러오는 중…</p>}
          {list?.count === 0 && (
            <div className="support-empty">
              <Inbox />
              아직 문의 내역이 없어요.
            </div>
          )}
          {list?.items.map((item) => (
            <button
              className="support-row"
              key={item.id}
              onClick={() => {
                select(item.id);
                setMode("view");
                setError("");
              }}
            >
              <span>
                <small>{dateText(item.createdAt)}</small>
                <b>{item.title}</b>
              </span>
              <em className={item.answer ? "answered" : ""}>{item.answer ? "답변 완료" : "답변 대기"}</em>
              <ChevronRight size={16} />
            </button>
          ))}
          <Pager page={page} count={list?.count ?? 0} go={go} />
        </>
      ) : (
        <>
          <button className="support-back" disabled={busy} onClick={back}>
            <ArrowLeft size={15} />내 문의
          </button>
          {id && !current ? (
            <p>더 이상 조회할 수 없는 문의예요.</p>
          ) : mode === "write" && !current?.answer ? (
            <form
              className="manage-form"
              onSubmit={(e) => {
                e.preventDefault();
                void send(e.currentTarget);
              }}
            >
              <MessageFields item={current} />
              <small>비밀번호나 개인 복구 링크는 적지 마세요.</small>
              <button className="primary" disabled={busy}>
                {id ? "수정 저장" : "문의 보내기"}
              </button>
            </form>
          ) : (
            current && (
              <>
                <h3>{current.title}</h3>
                <small>
                  {dateText(current.createdAt)} · {timeText(current.createdAt)}
                </small>
                <p className="message-body">{current.body}</p>
                <div className="support-answer">
                  <b>{current.answer ? "관리자 답변" : "답변 대기 중"}</b>
                  {current.answer && <p className="message-body">{current.answer}</p>}
                </div>
                {mode === "delete" && <p>이 문의와 답변을 삭제할까요? 되돌릴 수 없어요.</p>}
                <div className="support-actions">
                  {mode === "delete" ? (
                    <>
                      <button disabled={busy} onClick={() => setMode("view")}>
                        취소
                      </button>
                      <button disabled={busy} onClick={() => send()}>
                        삭제 확정
                      </button>
                    </>
                  ) : (
                    <>
                      {!current.answer && <button onClick={() => setMode("write")}>수정</button>}
                      <button onClick={() => setMode("delete")}>삭제</button>
                    </>
                  )}
                </div>
              </>
            )
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
