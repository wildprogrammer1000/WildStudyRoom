"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { AppWindow, Check, Copy, ExternalLink, LayoutGrid, Timer, UsersRound, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import type { SeatSnapshot } from "../lib/room";
import { SEAT_BOARD } from "../lib/streamer";
import { RoomLayout, SeatMap } from "./room-layout";
import { useBroadcastTimer, type BroadcastTimer } from "./use-broadcast-timer";
import { useRoom } from "./use-room";
import { NoticeBar } from "./support";
import { BroadcastFrame } from "./fullscreen";
import { Pixel } from "./art";
import { Modal } from "./receipts";
import { Pomodoro } from "./pomodoro";
import { ChromaPicker, timerSourceUrl, useChromaPreference } from "./timer-source";

function SourceActions({ timer, url, obsUrl }: { timer: boolean; url: string; obsUrl?: string }) {
  const [copied, setCopied] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const name = timer ? "뽀모도로" : "좌석표";

  async function copy() {
    if (!obsUrl) return;
    const address = new URL(obsUrl, location.origin).href;
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      window.prompt("OBS 브라우저 소스 주소", address);
    }
  }
  function launch() {
    const popup = timer
      ? window.open(url, "study-tomato", "popup,width=640,height=320")
      : window.open(url, "study-seat", "popup,width=960,height=540");
    setBlocked(!popup);
    popup?.focus();
  }
  return (
    <>
      <div className="dialog-actions">
        <button className="primary" aria-label={name + " 팝업 열기"} onClick={launch}>
          <ExternalLink size={16} />
          팝업 열기
        </button>
        <button
          className="secondary"
          disabled={!obsUrl}
          aria-label={name + " OBS 주소 복사"}
          onClick={copy}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? "복사 완료" : "OBS 주소 복사"}
        </button>
      </div>
      {blocked && (
        <p role="alert">
          팝업이 차단됐어요.{" "}
          <a href={url} target="_blank" rel="noopener">
            새 탭에서 열기
          </a>
        </p>
      )}
    </>
  );
}

function SourceTools({
  live,
  boardUrl,
  setHideStatus,
}: {
  live: BroadcastTimer;
  boardUrl: string;
  setHideStatus: (hide: boolean) => void;
}) {
  const [open, setOpen] = useState<"board" | "timer" | null>(null);
  const timer = open === "timer";
  const title = timer ? "뽀모도로 팝업" : "좌석표 팝업";
  const [color, selectColor] = useChromaPreference();
  const url = timer ? timerSourceUrl(color) : boardUrl;
  const obsUrl = !timer
    ? boardUrl
    : live.snapshot
      ? timerSourceUrl(color, live.snapshot.source)
      : undefined;
  return (
    <>
      <button className="nav-item" aria-haspopup="dialog" onClick={() => setOpen("board")}>
        <AppWindow />
        좌석표 팝업
      </button>
      <button
        className="nav-item"
        aria-haspopup="dialog"
        onClick={() => {
          live.activate();
          setOpen("timer");
        }}
      >
        <Timer />
        뽀모도로 팝업
      </button>
      {open && createPortal(
        <Modal label={title} kind="source-tools" close={() => setOpen(null)}>
          <h2>
            {timer ? <Timer /> : <Pixel name="seat" />}
            {title}
          </h2>
          {timer ? (
            <>
              <div className="source-caption">
                송출 미리보기 <span>640 × 320</span>
              </div>
              <div className="pom-source source-preview" style={{ backgroundColor: color }}>
                <Pomodoro view="preview" live={live} />
              </div>
              <ChromaPicker color={color} select={selectColor} />
              <p>
                {color
                  ? "OBS에서 크로마 키 필터의 키 색상을 위 색상과 맞춰 주세요."
                  : "OBS 브라우저 소스에서는 필터 없이도 배경이 투명해요."}
              </p>
            </>
          ) : (
            <>
              <p>팝업에서 더블클릭하거나 F 키를 누르면 주소창 없이 전체 화면으로 볼 수 있어요.</p>
              <label className="status-visibility">
                <input
                  type="checkbox"
                  checked={boardUrl === SEAT_BOARD}
                  onChange={(event) => {
                    setHideStatus(!event.target.checked);
                    const path = new URL(location.href);
                    if (event.target.checked) path.searchParams.delete("status");
                    else path.searchParams.set("status", "off");
                    window.history.replaceState(null, "", path);
                  }}
                />
                방송 화면과 새 좌석표에 공부 상태 표시
              </label>
            </>
          )}
          <SourceActions key={obsUrl} timer={timer} url={url} obsUrl={obsUrl} />
          {timer && (
            <p className="source-hint">
              {live.error ||
                (obsUrl
                  ? "복사한 주소를 OBS 브라우저 소스에 넣으세요. 방송 패널이나 팝업에서 조작하면 OBS에 바로 반영되고, 구간이 바뀔 때 알림음이 울려요."
                  : "송출 주소를 준비하고 있어요…")}
            </p>
          )}
        </Modal>, document.body
      )}
    </>
  );
}

function LivePanel({ live }: { live: BroadcastTimer }) {
  const [roomUrl, setRoomUrl] = useState<URL>();
  useEffect(() => {
    setRoomUrl(new URL("/", window.location.origin));
  }, []);
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!roomUrl) return;
    try {
      await navigator.clipboard.writeText(roomUrl.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("입장 링크", roomUrl.href);
    }
  }
  return (
    <aside className="panel invite">
      <h2>
        <UsersRound />
        함께 공부해요
      </h2>
      {roomUrl ? (
        <QRCodeSVG
          value={roomUrl.href}
          size={202}
          level="M"
          marginSize={3}
          fgColor="#282441"
          title="온라인 스터디카페 야생 입장 QR 코드"
        />
      ) : (
        <svg aria-hidden="true" width={202} height={202} visibility="hidden" />
      )}
      <p>
        QR 코드를 스캔하고
        <br />
        빈자리를 선택해 주세요.
      </p>
      <button className="secondary" disabled={!roomUrl} onClick={copy}>
        {copied ? (
          <>
            <Check size={17} />
            링크 복사 완료
          </>
        ) : (
          <>
            {roomUrl?.host}
            <Copy size={17} />
          </>
        )}
      </button>
      <div className="live-timer">
        <Pomodoro view="panel" live={live} />
      </div>
    </aside>
  );
}

export default function Streamer({ board, initial }: { board: boolean; initial: SeatSnapshot }) {
  const { seats: occupants, todayUsers, now, offline, refresh, notices } = useRoom(true, initial);
  const live = useBroadcastTimer(board ? "off" : "panel");
  const params = useSearchParams();
  const [hideStatus, setHideStatus] = useState(params.get("status") === "off");
  const boardUrl = hideStatus ? SEAT_BOARD + "?status=off" : SEAT_BOARD;
  const seats = hideStatus ? occupants?.map(({ status, ...seat }) => seat) : occupants;
  if (board)
    return (
      <BroadcastFrame className="board">
        <SeatMap occupied={seats} todayUsers={todayUsers} now={now} locked standalone />
        {offline && (
          <div role="status" className="toast">
            다시 연결하는 중…
          </div>
        )}
      </BroadcastFrame>
    );
  return (
    <RoomLayout
      streamer
      announcement={<NoticeBar notices={notices} />}
      offline={offline}
      refresh={refresh}
      navigation={
        <>
          <a className="nav-item board-link" href={boardUrl} title="좌석표만 보기 · Esc로 돌아오기">
            <LayoutGrid />
            좌석표만 보기
          </a>
          <SourceTools live={live} boardUrl={boardUrl} setHideStatus={setHideStatus} />
          <a href="/" className="nav-item live-exit" aria-label="방송 모드 종료" title="방송 모드 종료">
            <X />
            <span>방송 모드 종료</span>
          </a>
        </>
      }
    >
      <SeatMap occupied={seats} todayUsers={todayUsers} now={now} locked />
      <LivePanel live={live} />
    </RoomLayout>
  );
}
