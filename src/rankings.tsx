import { Trophy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { periods, type Period, type Rankings } from "../lib/rankings";
import { Modal } from "./receipts";
import { dateText, elapsedClock } from "./time";
import { request } from "./use-room";

const clock = (seconds: number) => elapsedClock(seconds * 1000);

function timeToClose(seconds: number) {
  if (!seconds) return "마감";
  const days = Math.floor(seconds / 86400);
  return `${days ? `${days}일 ` : ""}${clock(seconds % 86400)} 후 마감`;
}

function comparison({ rank, gap }: Rankings["me"]) {
  if (rank === null) return "공부를 시작하면 순위가 표시돼요.";
  if (gap === null) return "현재 1위예요!";
  const hours = Math.floor(gap / 3600);
  const minutes = Math.floor((gap % 3600) / 60);
  const seconds = gap % 60;
  const difference = [hours && `${hours}시간`, minutes && `${minutes}분`, seconds && `${seconds}초`]
    .filter(Boolean).join(" ");
  return `바로 위 순위와 ${difference} 차이`;
}

export function RankingDialog({ close }: { close: () => void }) {
  const [period, setPeriod] = useState<Period>("weekly");
  const [result, setResult] = useState<Rankings & { deadline: number }>();
  const [error, setError] = useState("");
  const [remaining, setRemaining] = useState(0);
  const latest = useRef(0);
  const data = result?.period === period ? result : undefined;

  const load = useCallback(async () => {
    // Ignore stale responses if the guest has switched periods.
    const id = ++latest.current;
    try {
      const response = await request<Rankings>(`/api/rankings?period=${period}`);
      if (id !== latest.current) return;
      setError("");
      // Use the server's KST period boundary even if the device clock is off.
      const left = response.end - response.now;
      setRemaining(Math.ceil(left / 1000));
      setResult({ ...response, deadline: Date.now() + left });
    } catch {
      if (id === latest.current) setError("랭킹을 불러오지 못했어요.");
    }
  }, [period]);

  useEffect(() => {
    setError("");
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  useEffect(() => {
    if (!data) return;
    const timer = window.setInterval(() => {
      setRemaining(Math.max(0, Math.ceil((data.deadline - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [data]);

  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load();
    };
    if (error) {
      const retry = window.setInterval(refresh, 60000);
      return () => window.clearInterval(retry);
    }
    if (!data) return;
    const refreshTimer = window.setTimeout(refresh, Math.min(60000, data.deadline - Date.now()));
    return () => window.clearTimeout(refreshTimer);
  }, [data, error, load]);

  return (
    <Modal label="공부 랭킹" kind="ranking-dialog" close={close}>
      <div className="rank-heading">
        <h2><Trophy aria-hidden="true" />공부 랭킹</h2>
        {data && <span role="timer">{timeToClose(remaining)}</span>}
      </div>
      <div className="rank-periods" role="group" aria-label="랭킹 기간">
        {(Object.keys(periods) as Period[]).map((key) => (
          <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>
            {periods[key].label}
          </button>
        ))}
      </div>
      {error && (
        <div className="rank-error" role="alert">
          {error}<button onClick={() => void load()}>다시 조회</button>
        </div>
      )}
      {!data && !error && <div className="rank-empty" role="status">랭킹을 불러오는 중…</div>}
      {data && (
        <>
          <div className="rank-period-info">
            <span>{dateText(data.start)}{period !== "daily" && ` – ${dateText(data.end - 1).slice(5)}`}</span>
            <b>TOP {periods[period].limit}</b>
          </div>
          {data.entries.length ? (
            <ol className="rank-list" key={period} aria-label={`${periods[period].label} 순공시간 순위`} tabIndex={0}>
              {data.entries.map(({ rank, guest, nickname, seconds, mine }, index) => (
                <li key={index} value={rank} className={mine ? "rank-mine" : ""}>
                  <span className="rank-place">
                    {rank <= 3 ? <span role="img" aria-label={`${rank}위`}>{["🥇", "🥈", "🥉"][rank - 1]}</span> : `${rank}위`}
                  </span>
                  <span className="rank-name" title={nickname}>{nickname ?? `게스트 ${guest}`}</span>
                  {mine && <small>나</small>}
                  <strong>{clock(seconds)}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <div className="rank-empty">아직 등록된 공부 기록이 없어요.</div>
          )}
          <div className="rank-summary">
            <div>
              <b>{data.me.rank ? `내 순위 · ${data.me.rank}위` : "내 순공시간"}</b>
              <strong>{clock(data.me.seconds)}</strong>
            </div>
            {comparison(data.me)}
          </div>
        </>
      )}
    </Modal>
  );
}
