"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Modal } from "./receipts";
import { request } from "./use-room";

const CHECK_INTERVAL = 60_000;
const REMIND_AFTER = 30 * 60_000;

export function UpdateNotice({ buildId }: { buildId: string }) {
  const pathname = usePathname();
  const [update, setUpdate] = useState<string>();
  const deferred = useRef<{ version: string; until: number } | null>(null);

  useEffect(() => {
    // The one-time connection code is removed from the URL and lost on reload.
    if (!buildId || pathname === "/connect") return;
    // Never cover the read-only OBS clock with a release dialog.
    if (pathname === "/live/pomodoro" && new URLSearchParams(location.search).has("source")) return;
    let pending: AbortController | undefined;
    async function check() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      try {
        const { version } = await request<{ version: string }>("/api/version", {
          credentials: "omit",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (controller.signal.aborted || typeof version !== "string" || !version.trim()) return;
        const later = deferred.current;
        const snoozed = later?.version === version && Date.now() < later.until;
        setUpdate(version === buildId || snoozed ? undefined : version);
      } catch {
        // A deployment or temporary network failure is not proof of a new build.
      }
    }
    void check();
    const timer = window.setInterval(check, CHECK_INTERVAL);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [buildId, pathname]);

  if (!update || pathname === "/connect") return null;
  const later = () => {
    deferred.current = { version: update, until: Date.now() + REMIND_AFTER };
    setUpdate(undefined);
  };
  return (
    <Modal label="업데이트 안내" close={later}>
      <h2>새 버전이 나왔어요</h2>
      <p>새로고침하면 최신 버전으로 바뀌어요. 이용 중인 좌석과 공부 기록은 그대로 유지돼요.</p>
      <div className="dialog-actions">
        <button className="secondary" onClick={later}>나중에</button>
        <button className="primary" onClick={() => window.location.reload()}>
          <RefreshCw size={17} aria-hidden="true" />
          다시 시작
        </button>
      </div>
    </Modal>
  );
}
