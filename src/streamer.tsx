import { useEffect, useState } from "react";
import { Check, Copy, LayoutGrid, UsersRound, X } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { STREAMER, SEAT_BOARD } from "../lib/streamer";
import { RoomLayout, SeatMap } from "./room-layout";
import { useRoom } from "./use-room";

const roomUrl = location.origin + "/";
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

export default function Streamer({ board }: { board: boolean }) {
  const { seats: occupants, now, offline, refresh } = useRoom(true);
  useEffect(() => {
    if (!board) return;
    function exit(e: KeyboardEvent) {
      if (e.key === "Escape") location.replace(STREAMER);
    }
    document.addEventListener("keydown", exit);
    return () => document.removeEventListener("keydown", exit);
  }, [board]);
  if (board)
    return (
      <main className="board">
        <SeatMap occupied={occupants} now={now} locked />
        {offline && (
          <div role="status" className="toast">
            다시 연결하는 중…
          </div>
        )}
      </main>
    );
  return (
    <RoomLayout
      streamer
      now={now}
      count={occupants?.length}
      offline={offline}
      refresh={refresh}
      navigation={
        <>
          <a className="nav-item board-link" href={SEAT_BOARD} title="좌석표만 보기 · Esc로 돌아오기">
            <LayoutGrid />
            좌석표만 보기
          </a>
          <a href="/" className="nav-item">
            <X />
            방송 모드 종료
          </a>
        </>
      }
    >
      <SeatMap occupied={occupants} now={now} locked />
      <LivePanel />
    </RoomLayout>
  );
}
