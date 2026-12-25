"use client";

import { Brand } from "./brand";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  KeyRound,
  Pencil,
  ReceiptText,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import { QRCodeCanvas } from "qrcode.react";
import { nicknameError, NICKNAME_LIMIT } from "../lib/nickname";
import { Pixel } from "./art";
import { Modal } from "./receipts";
import { countdown, dateText } from "./time";
import { request } from "./use-room";

type Kind = "link" | "recovery";
type Grant = { kind: Kind; token: string; now: number; expiresAt: number };
function deviceRequest<T>(endpoint: "issue" | "redeem" | "revoke", kind: Kind, token?: string) {
  return request<T>("/api/devices/" + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, token }),
  });
}
function message(error: unknown) {
  return error instanceof Error && error.name === "Error"
    ? error.message
    : "연결을 확인하고 다시 시도해 주세요.";
}

function PrivateCode({ kind, back }: { kind: Kind; back: () => void }) {
  const recovery = kind === "recovery";
  const [grant, setGrant] = useState<Grant>();
  const qr = useRef<HTMLCanvasElement>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const link = grant ? `${location.origin}/connect#${kind}:${grant.token}` : "";
  useEffect(() => {
    if (!grant || recovery) return;
    const end = Date.now() + grant.expiresAt - grant.now;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setSecondsLeft(left);
      if (!left) {
        setGrant(undefined);
        setNotice("유효 시간이 지났어요. 새 QR을 발급해 주세요.");
      }
    }, 500);
    return () => clearInterval(timer);
  }, [grant, recovery]);

  async function issue() {
    setBusy(true);
    setNotice("");
    try {
      const code = await deviceRequest<Grant>("issue", kind);
      setSecondsLeft(Math.ceil((code.expiresAt - code.now) / 1000));
      setGrant(code);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }
  async function revoke() {
    setBusy(true);
    try {
      await deviceRequest("revoke", kind, grant?.token);
      setGrant(undefined);
      setNotice("사용하지 않은 QR을 폐기했어요.");
    } catch (error) {
      setNotice(message(error));
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("개인 링크를 복사했어요. 본인만 보관해 주세요.");
    } catch {
      setNotice("링크를 복사할 수 없어요. QR을 스캔해 주세요.");
    }
  }
  function save() {
    if (!qr.current || !grant) return;
    const anchor = document.createElement("a");
    anchor.download = `야생스터디카페_개인복구QR_공유금지_${dateText(grant.now)}.png`;
    anchor.href = qr.current.toDataURL("image/png");
    anchor.click();
  }
  return (
    <div className="device-code">
      <button className="device-back" onClick={back} disabled={busy}>
        <ArrowLeft size={16} />
        게스트 정보
      </button>
      <h2>{recovery ? "개인 복구 QR" : "다른 기기 연결"}</h2>
      <p className="device-warning">
        <ShieldAlert size={19} />이 QR과 링크로 내 스터디 티켓을 보거나 퇴실할 수 있어요. 다른 사람에게 보여
        주거나 공유하지 마세요.
      </p>
      {!grant ? (
        <>
          <p>
            {recovery
              ? "쿠키를 잃어버려도 저장한 QR로 기록을 한 번 복구할 수 있어요. 1년간 유효하고, 재발급하면 이전 복구 QR은 무효가 돼요."
              : "내 휴대폰이나 다른 기기에서 QR을 스캔하면 같은 좌석과 기록을 사용할 수 있어요. 연결 QR은 5분간 한 번만 사용할 수 있어요."}
          </p>
          <button className="primary" disabled={busy} onClick={issue}>
            {recovery ? "복구 QR 발급" : "연결 QR 발급"}
          </button>
        </>
      ) : (
        <>
          <QRCodeCanvas
            ref={qr}
            value={link}
            level="M"
            size={480}
            marginSize={4}
            fgColor="#252340"
            title={recovery ? "개인 복구 QR" : "기기 연결 QR"}
          />
          <div className="device-valid">
            {recovery
              ? dateText(grant.expiresAt) + "까지"
              : "남은 시간 " + countdown(secondsLeft * 1000).slice(3)}{" "}
            · 1회용
          </div>
          <p>
            {recovery
              ? "지금 QR을 저장하세요. 나중에 스캔하거나 개인 링크를 열어 복구할 수 있어요."
              : "연결할 기기에서 QR을 스캔하거나 개인 링크를 연 뒤 연결을 확인해 주세요."}
          </p>
          <div className="device-buttons">
            {recovery && (
              <button className="secondary" onClick={save}>
                <Download size={17} />
                QR 저장
              </button>
            )}
            <button className="secondary" onClick={copy}>
              <Copy size={17} />
              링크 복사
            </button>
          </div>
          <button disabled={busy} className="device-revoke" onClick={revoke}>
            미사용 QR 폐기
          </button>
        </>
      )}
      {notice && (
        <p className="device-status" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}

function NicknameEditor({
  current,
  save,
  back,
}: {
  current?: string;
  save: (name: string) => Promise<void>;
  back: () => void;
}) {
  const [draft, setDraft] = useState(current ?? "");
  const [checked, setChecked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const name = draft.normalize("NFC");
  const invalid = nicknameError(name);
  const unchanged = name === current;
  const canCheck = !busy && !invalid && !unchanged;
  const available = !!name && name === checked && !unchanged;
  const warning = error || (draft && invalid);

  async function submit() {
    if (!canCheck) return;
    setBusy(true);
    setError("");
    try {
      if (available) {
        await save(name);
        back();
      } else {
        await request("/api/nickname/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nickname: name }),
        });
        setChecked(name);
      }
    } catch (err) {
      setChecked("");
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="nickname-editor"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <h2>
        <Pencil size={20} />닉네임 변경
      </h2>
      <p>공부 랭킹에 공개되는 이름이에요. 개인 정보는 넣지 마세요.</p>
      <div className="nickname-field">
        <input
          autoFocus
          aria-label="새 닉네임"
          aria-describedby="nickname-rules nickname-feedback"
          aria-invalid={!!warning}
          placeholder="새 닉네임"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          readOnly={busy}
          value={draft}
          onChange={(event) => {
            setDraft(event.target.value);
            setChecked("");
            setError("");
          }}
        />
        <button className="secondary" type={available ? "button" : "submit"} disabled={!canCheck || available}>
          {busy && !available ? "확인 중…" : "중복 확인"}
        </button>
      </div>
      <p id="nickname-rules">2~{NICKNAME_LIMIT}자 · 한글, 영문, 숫자, 밑줄(_)</p>
      <p id="nickname-feedback" role="status" className={warning ? "warning" : available ? "accent" : ""}>
        {warning || (unchanged && "현재 사용 중인 닉네임이에요.") || (available && "사용할 수 있는 닉네임이에요.")}
      </p>
      <div className="dialog-actions">
        <button type="button" className="secondary" disabled={busy} onClick={back}>
          취소
        </button>
        <button className="primary" disabled={busy || !available}>
          {busy && available ? "저장 중…" : "저장"}
        </button>
      </div>
    </form>
  );
}

export function GuestProfile({
  guest,
  nickname,
  saveNickname,
  close,
  history,
}: {
  guest: string;
  nickname?: string;
  saveNickname: (name: string) => Promise<void>;
  close: () => void;
  history: () => void;
}) {
  const [kind, setKind] = useState<Kind | "nickname">();
  const back = () => setKind(undefined);
  return (
    <Modal label="게스트 정보" kind="guest-profile" close={close}>
      {kind === "nickname" ? (
        <NicknameEditor current={nickname} save={saveNickname} back={back} />
      ) : kind ? (
        <PrivateCode kind={kind} back={back} />
      ) : (
        <>
          <h2>
            <Pixel name="cat" />
            <span>{nickname ?? `게스트 ${guest}`}</span>
          </h2>
          <p>브라우저 쿠키를 지우기 전에 복구 QR을 저장해 두세요. 닉네임만으로는 기록을 복구할 수 없어요.</p>
          <div className="device-options">
            <button onClick={() => setKind("nickname")}>
              <Pencil />닉네임 변경
              <ChevronRight />
            </button>
            <button onClick={history}>
              <ReceiptText />이용내역 보기
              <ChevronRight />
            </button>
            <button onClick={() => setKind("link")}>
              <Smartphone />
              다른 기기 연결
              <ChevronRight />
            </button>
            <button onClick={() => setKind("recovery")}>
              <KeyRound />
              복구 QR 만들기
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export function LinkDevice() {
  const [code, setCode] = useState<RegExpExecArray | null>();
  const recovery = code?.[1] === "recovery";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    // Fragments are client-only. Keep the captured value across Strict Mode's
    // effect replay, after removing the credential from the address bar.
    const match = /^#(link|recovery):([A-Za-z0-9_-]{43})$/.exec(window.location.hash);
    setCode((previous) => (previous === undefined ? match : previous));
    window.history.replaceState(window.history.state, "", "/connect");
  }, []);
  async function redeem() {
    if (!code) return;
    setBusy(true);
    setError("");
    try {
      await request("/api/room");
      await deviceRequest("redeem", recovery ? "recovery" : "link", code[2]);
      location.replace("/");
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  return (
    <main className="device-connect">
      <section className="panel">
        <Brand />
        {code === undefined ? (
          <p role="status">개인 QR을 확인하고 있어요.</p>
        ) : code ? (
          <>
            <h2>{recovery ? "공부 기록을 복구할까요?" : "이 기기를 연결할까요?"}</h2>
            <p>
              본인이 발급한 QR인지 확인해 주세요. 연결된 기기끼리는 스터디 티켓과 이용 중인 좌석, 받은 응원
              메시지를 공유해요.
            </p>
            <p className="device-warning">
              <ShieldAlert size={19} />
              다른 사람에게 받은 링크라면 연결하지 마세요. 앞으로의 공부 기록도 상대에게 보여요.
            </p>
            <button className="primary" disabled={busy} onClick={redeem}>
              {recovery ? "기록 복구하기" : "이 기기 연결하기"}
            </button>
          </>
        ) : (
          <p>개인 QR을 다시 스캔하거나 유효한 연결 링크를 열어 주세요.</p>
        )}
        {error && <p role="alert">{error}</p>}
        <a href="/">스터디카페로 돌아가기</a>
      </section>
    </main>
  );
}
