"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Armchair,
  Check,
  ChevronRight,
  Clipboard,
  ExternalLink,
  Inbox,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessagesSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  UserRoundCheck,
} from "lucide-react";
import {
  ADMIN_PASSWORD_MIN,
  BODY_LIMIT,
  type AdminInquiry,
  type AdminSession,
  type Member,
  type Notice,
  type Overview,
  type Page,
} from "../lib/management";
import { CAPACITY } from "../lib/room";
import { Modal } from "./receipts";
import { MessageFields, Pager } from "./support";
import { Navigation } from "./navigation";
import { dateText, pad, timeText, weekday } from "./time";

const tabs = {
  overview: { label: "대시보드", icon: LayoutDashboard },
  users: { label: "사용자", icon: Users },
  inquiries: { label: "문의 관리", icon: MessagesSquare },
  notices: { label: "공지사항", icon: Megaphone },
  password: { label: "비밀번호 변경", icon: KeyRound },
};
type Tab = keyof typeof tabs;
type Table = "users" | "inquiries" | "notices";
type Row = Member | AdminInquiry | Notice;
type Editor = { table: Table; item?: Row; deleting?: boolean };
const labels = { users: "사용자", inquiries: "문의", notices: "공지" };
const stamp = (at: number) => dateText(at) + " " + timeText(at);

async function api<T>(route: string, method = "GET", data?: object): Promise<T> {
  const response = await fetch("/api/admin/" + route, {
    cache: "no-store",
    method,
    signal: AbortSignal.timeout(12000),
    headers: { "Content-Type": "application/json" },
    body: data && JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (response.status === 401 && route !== "login") location.reload();
  if (!response.ok || !result)
    throw new Error(result?.error ?? "요청에 실패했어요. 잠시 후 다시 시도해 주세요.");
  return result;
}

function Mark() {
  return (
    <div className="admin-mark">
      <img src="/favicon.svg" alt="" />
      야생<span>ADMIN</span>
    </div>
  );
}

function Credentials({ session, done }: { session: AdminSession; done: (value: AdminSession) => void }) {
  const login = !session.loggedIn;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    if (!login && values.confirm !== values.newPassword) return setError("새 비밀번호가 일치하지 않아요.");
    delete values.confirm;
    setError("");
    setBusy(true);
    try {
      done(await api<AdminSession>(login ? "login" : "password", "POST", values));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="manage-form" onSubmit={submit}>
      {login && (
        <label>
          아이디
          <input name="username" required autoComplete="username" autoFocus />
        </label>
      )}
      <label>
        {login ? "비밀번호" : "현재 비밀번호"}
        <input name="password" type="password" maxLength={128} required autoComplete="current-password" />
      </label>
      {login && session.needsCode && (
        <label>
          초기 설정 코드
          <input name="code" required autoComplete="off" />
          <small>첫 로그인에는 서버에서 발급한 일회용 코드가 필요합니다.</small>
        </label>
      )}
      {!login && (
        <>
          <label>
            새 비밀번호
            <input
              name="newPassword"
              type="password"
              minLength={ADMIN_PASSWORD_MIN}
              maxLength={128}
              required
              placeholder={`${ADMIN_PASSWORD_MIN}자 이상`}
              autoComplete="new-password"
            />
          </label>
          <label>
            새 비밀번호 확인
            <input name="confirm" type="password" required autoComplete="new-password" />
          </label>
          <small>비밀번호를 변경하면 다른 기기의 관리자 세션이 종료됩니다.</small>
        </>
      )}
      {error && <div role="alert">{error}</div>}
      <button className="admin-button solid" disabled={busy}>
        {busy ? "처리 중…" : login ? "로그인" : "비밀번호 변경"}
      </button>
    </form>
  );
}

function Status({ item }: { item: AdminInquiry | Notice }) {
  const inquiry = "answer" in item;
  const active = inquiry ? !!item.answer : !!item.published;
  const label = inquiry ? (active ? "답변 완료" : "답변 대기") : active ? "게시 중" : "비공개";
  return <span className={"admin-status " + (active ? "done" : inquiry ? "pending" : "")}>{label}</span>;
}

function Summary({
  data,
  go,
  edit,
}: {
  data: Overview;
  go: (tab: Tab) => void;
  edit: (editor: Editor) => void;
}) {
  const maximum = Math.max(1, ...data.week.map((d) => d.users));
  return (
    <>
      <div className="admin-metrics">
        {[
          { icon: Users, label: "전체 사용자", value: data.users, unit: "명" },
          { icon: UserRoundCheck, label: "오늘 이용자", value: data.today, unit: "명" },
          { icon: Armchair, label: "이용 중인 좌석", value: data.seats.length, unit: "/ " + CAPACITY + "석" },
          { icon: MessagesSquare, label: "답변 대기", value: data.pending, unit: "건" },
        ].map(({ icon: Icon, label, value, unit }) => (
          <section className="admin-card" key={label}>
            <span>
              <Icon size={18} />
            </span>
            {label}
            <strong>
              {value.toLocaleString("ko-KR")} <small>{unit}</small>
            </strong>
          </section>
        ))}
      </div>
      <div className="admin-panels">
        <section className="admin-card">
          <div className="card-top">
            <h2>일별 이용자</h2>
            <small>최근 7일 · 명</small>
          </div>
          <div className="admin-chart">
            {data.week.map((d) => (
              <div key={d.date}>
                <b>{d.users}</b>
                <i style={{ height: Math.max(2, (d.users / maximum) * 96) }} />
                <span>
                  {dateText(d.date).slice(5).replace(".", "/")} {weekday(d.date)}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="admin-card">
          <div className="card-top">
            <h2>좌석 현황</h2>
            <small>{CAPACITY - data.seats.length}석 이용 가능</small>
          </div>
          <div className="admin-seats">
            {Array.from({ length: CAPACITY }, (_, i) => (
              <span
                className={data.seats.includes(i + 1) ? "occupied" : ""}
                key={i}
                title={data.seats.includes(i + 1) ? "이용 중" : "이용 가능"}
              >
                {pad(i + 1)}
              </span>
            ))}
          </div>
        </section>
        {(["inquiries", "notices"] as const).map((table) => (
          <section className="admin-card" key={table}>
            <div className="card-top">
              <h2>{table === "inquiries" ? "최근 문의" : "최근 공지"}</h2>
              <button onClick={() => go(table)}>
                전체 보기
                <ChevronRight size={15} />
              </button>
            </div>
            {!data[table].length && (
              <div className="admin-empty">
                <Inbox />
                등록된 {labels[table]}가 없습니다.
              </div>
            )}
            {data[table].map((row) => (
              <button className="admin-recent" key={row.id} onClick={() => edit({ table, item: row })}>
                <span>{row.title}</span>
                <Status item={row} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

function Records({ table, data, edit }: { table: Table; data: Page<Row>; edit: (editor: Editor) => void }) {
  const headers = {
    users: ["ID", "사용자", "사용자 번호", "이용 횟수", "현재 좌석", "등록일"],
    inquiries: ["ID", "문의 제목", "사용자", "접수일", "상태"],
    notices: ["ID", "공지 제목", "수정일", "상태"],
  };
  return (
    <div className="admin-grid">
      <table>
        <thead>
          <tr>
            {headers[table].map((text) => (
              <th key={text}>{text}</th>
            ))}
            <th>관리</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item) => {
            const open = () => edit({ table, item });
            return (
              <tr key={item.id}>
                <td data-label="ID">{item.id}</td>
                <td>
                  <button className="record-link" onClick={open}>
                    {"number" in item ? (item.nickname ?? "사용자 " + item.number) : item.title}
                  </button>
                </td>
                {"number" in item ? (
                  <>
                    <td data-label="사용자 번호">{item.number}</td>
                    <td data-label="이용 횟수">{item.visits}회</td>
                    <td data-label="현재 좌석">
                      {item.seat ? <span className="admin-status done">{pad(item.seat)}번</span> : "—"}
                    </td>
                    <td data-label="등록일">{dateText(item.createdAt)}</td>
                  </>
                ) : (
                  <>
                    {"answer" in item && (
                      <td data-label="사용자">
                        {item.name} · #{item.userId}
                      </td>
                    )}
                    <td data-label={"createdAt" in item ? "접수일" : "수정일"}>
                      {stamp("createdAt" in item ? item.createdAt : item.updatedAt)}
                    </td>
                    <td data-label="상태">
                      <Status item={item} />
                    </td>
                  </>
                )}
                <td>
                  <div className="row-actions">
                    <button onClick={open}>
                      <Pencil size={14} />
                      {"answer" in item && !item.answer ? "답변" : "수정"}
                    </button>
                    <button
                      className="remove"
                      onClick={() => edit({ table, item, deleting: true })}
                      aria-label={labels[table] + " " + item.id + " 삭제"}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!data.items.length && (
        <div className="admin-empty">
          <Inbox />
          표시할 데이터가 없습니다.
        </div>
      )}
    </div>
  );
}

function RecordDialog({ editor, close, saved }: { editor: Editor; close: () => void; saved: () => void }) {
  const { table, item, deleting } = editor;
  const [error, setError] = useState("");
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const answering = item && "answer" in item;
  const title = labels[table] + (deleting ? " 삭제" : !item ? " 추가" : answering ? " 답변" : " 수정");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await api<{ invite?: string }>(table, deleting ? "DELETE" : item ? "PATCH" : "POST", {
        ...fields,
        id: item?.id,
        published: fields.published === "on",
        userId: fields.userId ? Number(fields.userId) : undefined,
      });
      saved();
      if (result.invite) setInvite(location.origin + "/connect#link:" + result.invite);
      else close();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      label={title}
      kind="admin-dialog"
      close={() => {
        if (!busy) close();
      }}
    >
      <h2>{invite ? "사용자를 추가했습니다" : title}</h2>
      {invite ? (
        <>
          <p>새 사용자에게 전달할 1회용 초대 링크입니다. 5분 후 만료되며 창을 닫으면 다시 볼 수 없습니다.</p>
          <input
            className="manage-input"
            readOnly
            aria-label="초대 링크"
            value={invite}
            onFocus={(e) => e.target.select()}
          />
          <button
            className="admin-button solid"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(invite);
                setCopied(true);
              } catch {
                setError("위 링크를 직접 선택해 복사해 주세요.");
              }
            }}
          >
            <Clipboard size={16} />
            {copied ? "복사 완료" : "링크 복사"}
          </button>
        </>
      ) : (
        <form className="manage-form" onSubmit={submit}>
          {deleting ? (
            <div>
              <b>{item && ("number" in item ? (item.nickname ?? "사용자 " + item.number) : item.title)}</b>
              <p>
                {table === "users"
                  ? "이 사용자의 스터디 티켓, 문의, 기기 연결도 모두 삭제됩니다."
                  : "이 항목을 삭제합니다."}{" "}
                삭제 후에는 되돌릴 수 없습니다.
              </p>
            </div>
          ) : table === "users" ? (
            <>
              <label>
                닉네임
                <input
                  name="nickname"
                  autoFocus
                  required
                  defaultValue={item && "number" in item ? (item.nickname ?? "") : ""}
                  placeholder="2~12자 · 한글, 영문, 숫자, 밑줄"
                />
              </label>
              {!item && <small>사용자를 추가하면 5분 동안 유효한 초대 링크가 발급됩니다.</small>}
            </>
          ) : answering ? (
            <>
              <div className="admin-question">
                <small>
                  {item.name} · {stamp(item.createdAt)}
                </small>
                <h3>{item.title}</h3>
                <p className="message-body">{item.body}</p>
              </div>
              <label>
                답변 내용
                <textarea required rows={6} name="answer" maxLength={BODY_LIMIT} defaultValue={item.answer} />
              </label>
            </>
          ) : (
            <>
              {table === "inquiries" && (
                <label>
                  사용자 ID
                  <input name="userId" type="number" required min="1" placeholder="사용자 탭의 ID" />
                </label>
              )}
              <MessageFields item={item && "title" in item ? item : undefined} />
              {table === "notices" && (
                <label className="publish-label">
                  <input
                    type="checkbox"
                    name="published"
                    defaultChecked={item && "published" in item ? !!item.published : true}
                  />
                  실시간 공지로 게시
                </label>
              )}
            </>
          )}
          <div className="dialog-actions">
            <button type="button" disabled={busy} className="admin-button" onClick={close}>
              취소
            </button>
            <button className={"admin-button " + (deleting ? "danger" : "solid")} disabled={busy}>
              {deleting ? "삭제" : answering ? "답변 저장" : "저장"}
            </button>
          </div>
        </form>
      )}
      {error && <div role="alert">{error}</div>}
    </Modal>
  );
}

export default function Admin() {
  const [session, setSession] = useState<AdminSession>();
  const [tab, setTab] = useState<Tab>("overview");
  const [editor, edit] = useState<Editor>();
  const [page, goPage] = useState(1);
  const [q, search] = useState("");
  const [keyword, setKeyword] = useState("");
  const [pending, filter] = useState(false);
  const [data, setData] = useState<Overview | Page<Row>>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  const [updated, setUpdated] = useState(0);
  const [feedback, setFeedback] = useState("");
  const ready = session?.loggedIn && !session.mustChange;
  const refresh = useCallback(() => reload((n) => n + 1), []);
  const go = (next: Tab) => {
    setTab(next);
    goPage(1);
    search("");
    setKeyword("");
    filter(false);
    setData(undefined);
    setError("");
    refresh();
  };
  useEffect(() => {
    api<AdminSession>("session")
      .then(setSession)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!ready || tab === "password") return;
    let cancelled = false;
    const query = new URLSearchParams({ page: String(page), q, pending: pending ? "1" : "0" });
    api<Overview | Page<Row>>(tab + "?" + query)
      .then((result) => {
        if (cancelled) return;
        if ("items" in result && !result.items.length && page > 1) {
          goPage(page - 1);
          return;
        }
        setData(result);
        setUpdated(Date.now());
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, ready, page, q, pending, revision]);
  useEffect(() => {
    if (!ready) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [ready, refresh]);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function logout() {
    try {
      setSession(await api<AdminSession>("logout", "POST", {}));
      go("overview");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!session)
    return (
      <main className="admin-login">
        {error ? <button onClick={() => location.reload()}>{error} · 다시 시도</button> : "불러오는 중…"}
      </main>
    );
  if (!ready)
    return (
      <main className="admin-login">
        <section className="admin-card">
          <Mark />
          <h1>{session.loggedIn ? "초기 비밀번호 변경" : "관리자 로그인"}</h1>
          {session.loggedIn && <p>관리 기능을 사용하려면 초기 비밀번호를 변경하세요.</p>}
          <Credentials key={String(session.loggedIn)} session={session} done={setSession} />
          {session.loggedIn ? (
            <button className="back-site" onClick={logout}>
              로그아웃
            </button>
          ) : (
            <a href="/" className="back-site">
              스터디카페로 돌아가기
              <ArrowUpRight size={15} />
            </a>
          )}
          {error && <div role="alert">{error}</div>}
        </section>
      </main>
    );
  return (
    <div className="admin-shell">
      <aside>
        <Mark />
        <Navigation title="관리자 메뉴">
          {(Object.keys(tabs) as Tab[]).map((key) => {
            const { label, icon: Icon } = tabs[key];
            return (
              <button key={key} aria-current={key === tab ? "page" : undefined} onClick={() => go(key)}>
                <Icon size={19} />
                {label}
              </button>
            );
          })}
          <a href="/" target="_blank" rel="noopener">
            <ExternalLink size={18} />
            스터디카페 열기
          </a>
          <button onClick={logout}>
            <LogOut size={18} />
            로그아웃
          </button>
        </Navigation>
      </aside>
      <main>
        <div className="admin-content">
          <div className="admin-heading">
            <h1>{tabs[tab].label}</h1>
            {tab !== "password" && (
              <div>
                {updated > 0 && <small>{stamp(updated)} 기준</small>}
                <button className="admin-button" onClick={refresh} aria-label="새로고침">
                  <RefreshCw size={16} />
                </button>
              </div>
            )}
          </div>
          {error && <div role="alert">{error}</div>}
          {feedback && (
            <div className="admin-feedback" role="status">
              <Check size={16} />
              {feedback}
            </div>
          )}
          {tab === "password" ? (
            <section className="admin-card admin-password">
              <h2>
                <ShieldCheck size={20} />
                관리자 계정 · admin
              </h2>
              <Credentials
                session={session}
                done={(value) => {
                  setSession(value);
                  go("overview");
                  setFeedback("비밀번호를 변경했습니다.");
                }}
              />
            </section>
          ) : tab === "overview" ? (
            data && "week" in data && <Summary data={data} go={go} edit={edit} />
          ) : (
            <section className="admin-card admin-table" key={tab}>
              <div className="admin-tools">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    search(keyword.trim());
                    goPage(1);
                    refresh();
                  }}
                >
                  <input
                    className="manage-input"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    maxLength={100}
                    aria-label="검색어"
                    placeholder={
                      tab === "users"
                        ? "닉네임, 사용자 번호, ID"
                        : tab === "notices"
                          ? "제목 또는 내용"
                          : "제목, 내용, 사용자"
                    }
                  />
                  <button aria-label="검색">
                    <Search size={18} />
                  </button>
                </form>
                {tab === "inquiries" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={pending}
                      onChange={(e) => {
                        filter(e.target.checked);
                        goPage(1);
                      }}
                    />
                    답변 대기만
                  </label>
                )}
                <button className="admin-button solid" onClick={() => edit({ table: tab })}>
                  <Plus size={17} />
                  {labels[tab]} 추가
                </button>
              </div>
              {data && "items" in data && (
                <>
                  <small>총 {data.count.toLocaleString("ko-KR")}건</small>
                  <Records data={data} table={tab} edit={edit} />
                  <Pager page={page} count={data.count} go={goPage} />
                </>
              )}
            </section>
          )}
          {!data && !error && tab !== "password" && <div className="admin-empty">불러오는 중…</div>}
          {editor && (
            <RecordDialog
              editor={editor}
              close={() => edit(undefined)}
              saved={() => {
                refresh();
                setFeedback(editor.deleting ? "삭제했습니다." : "저장했습니다.");
              }}
            />
          )}
        </div>
      </main>
    </div>
  );
}
