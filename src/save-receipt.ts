import { crown } from "./crown.ts";
import QRCode from "qrcode";
import { visitTimes, type Receipt } from "../lib/room.ts";
import { dateText, timeText, pad, duration, elapsed, elapsedClock } from "./time.ts";

const ink = "#292746";
const violet = "#7054e9";
const muted = "#66627e";

export function studySummary(receipt: Receipt, now: number) {
  const { total, study, rest } = visitTimes(receipt, now);
  // Allocate the fractional second once so the displayed parts add up to the total.
  const extra = Math.floor(total / 1000) - Math.floor(study / 1000) - Math.floor(rest / 1000);
  // While live, assign any carry to the running clock so the paused one never ticks.
  const active = receipt.leftAt == null && now < receipt.endsAt;
  const carryToStudy = active ? receipt.restStartedAt == null : study % 1000 >= rest % 1000;
  const studySeconds = Math.floor(study / 1000) + (carryToStudy ? extra : 0);
  const restSeconds = Math.floor(total / 1000) - studySeconds;
  const fraction = total ? study / total : 0;
  const percent = Math.round(fraction * 100);
  return {
    total: elapsedClock(total),
    fraction,
    empty: total === 0,
    rows: [
      { label: "순공시간", time: elapsedClock(studySeconds * 1000), percent, color: violet },
      {
        label: "휴식시간",
        time: elapsedClock(restSeconds * 1000),
        percent: total ? 100 - percent : 0,
        color: "#ffb34e",
      },
    ],
  };
}

export type StudySummary = ReturnType<typeof studySummary>;

function drawStudy(ctx: CanvasRenderingContext2D, data: StudySummary, top: number) {
  ctx.save();
  ctx.translate(56, top);
  ctx.textAlign = "left";
  ctx.fillStyle = ink;
  ctx.font = '700 19px "Pretendard", sans-serif';
  ctx.fillText("오늘의 공부", 0, 34);
  ctx.textAlign = "right";
  ctx.fillStyle = muted;
  ctx.font = '600 15px "Pretendard", sans-serif';
  ctx.fillText("총 이용 " + data.total, 328, 34);
  const start = -Math.PI / 2;
  ctx.fillStyle = data.empty ? "#e7e4ef" : data.rows[1].color;
  ctx.beginPath();
  ctx.arc(45, 97, 44, 0, 2 * Math.PI);
  ctx.fill();
  if (data.fraction > 0) {
    ctx.fillStyle = data.rows[0].color;
    ctx.beginPath();
    ctx.moveTo(45, 97);
    ctx.arc(45, 97, 44, start, start + 2 * Math.PI * data.fraction);
    ctx.fill();
  }
  data.rows.forEach(({ label, time, percent, color }, index) => {
    const y = 83 + index * 39;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(115, y - 6, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.font = '650 16px "Pretendard", sans-serif';
    ctx.fillText(label, 128, y);
    ctx.textAlign = "right";
    ctx.fillStyle = muted;
    ctx.fillText(percent + "%", 231, y);
    ctx.fillStyle = index ? ink : violet;
    ctx.font = '750 19px "Pretendard", sans-serif';
    ctx.fillText(time, 328, y);
  });
  ctx.restore();
}

function drawEmblem(ctx: CanvasRenderingContext2D, gold: boolean) {
  const pixels = gold ? crown : [
    ".##........##.",
    ".###......###.",
    ".############.",
    "##############",
    "###yy####yy###",
    "###yy####yy###",
    "######pp######",
    ".############.",
    "...########...",
  ];
  const palette: Record<string, string> = gold
    ? { x: "#302848", y: "#ffdc73", w: "#fff", o: "#f4ad72", p: "#ffabc7" }
    : { "#": "#232037", y: "#ffdc65", p: "#ffaca6" };
  const scale = gold ? 3 : 4;
  pixels.forEach((line, y) =>
    [...line].forEach((pixel, x) => {
      if (pixel === ".") return;
      ctx.fillStyle = palette[pixel];
      ctx.fillRect(220 + (x - line.length / 2) * scale, 52 + y * scale, scale, scale);
    }),
  );
}

// Use the entire unguessable receipt id, not the eight-character display number.
// Only this record is public. Never include cookies or device codes in a receipt.
export function verificationUrl(id: string, origin = location.origin) {
  return new URL("/verify/" + encodeURIComponent(id), origin).href;
}

function drawQR(ctx: CanvasRenderingContext2D, url: string, top: number) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: "M" });
  // Draw whole physical pixels, with four clear modules on every edge.
  const pitch = Math.floor(450 / (modules.size + 8));
  const offset = Math.floor((450 - modules.size * pitch) / 2);
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = ink;
  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column)) {
        ctx.fillRect(45 * 3 + offset + column * pitch, top * 3 + offset + row * pitch, pitch, pitch);
      }
    }
  }
  ctx.restore();
}

export function ticketData(receipt: Receipt, now: number) {
  const { id, seat, minutes, startedAt, endsAt, leftAt } = receipt;
  const gold = receipt.edition === "gold";
  const subtitle = "온라인 스터디카페";
  const editionLabel = gold ? "VIP석" : null;
  const ticket = id.slice(0, 8).toUpperCase();
  const end = leftAt ?? endsAt;
  const done = leftAt != null || now >= end;
  const fields = [
    ["이용 날짜", dateText(startedAt)],
    ["좌석 번호", (gold ? "VIP석 " : "") + pad(seat) + "번"],
    ...(receipt.extensionCount
      ? [
          ["최초 이용권", duration(minutes - receipt.extendedMinutes)],
          ["추가 연장", "+" + duration(receipt.extendedMinutes)],
          ["연장 횟수", receipt.extensionCount + "회"],
        ]
      : [["이용권", duration(minutes)]]),
    ["입실 시간", timeText(startedAt)],
    [done ? "퇴실 시간" : "퇴실 예정", timeText(end, startedAt)],
  ];
  // Do not invent a study/rest ratio for old, untracked receipts.
  const summary = receipt.restMs != null ? studySummary(receipt, now) : null;
  if (done && !summary) fields.push(["공부 시간", elapsed(end - startedAt)]);
  return { ticket, fields, summary, gold, subtitle, editionLabel };
}

export async function saveReceipt(receipt: Receipt, now: number): Promise<void> {
  const { ticket, fields, summary, gold, subtitle, editionLabel } = ticketData(receipt, now);
  const accent = gold ? "#88500a" : violet;

  await Promise.all([
    document.fonts.load('700 28px "Galmuri"', "야생"),
    document.fonts.load('700 18px "Pretendard"', "이용권 01"),
  ]);
  const canvas = document.createElement("canvas");
  const headerBottom = editionLabel ? 207 : 183;
  const fieldsTop = headerBottom + (summary ? 160 : 0);
  const divider = fieldsTop + 27 + fields.length * 42;
  const height = divider + 203;
  canvas.width = 440 * 3;
  canvas.height = height * 3;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("스터디 티켓 이미지를 만들 수 없어요.");
  ctx.scale(3, 3);
  if (gold) {
    const foil = ctx.createLinearGradient(0, 0, 440, height);
    foil.addColorStop(0, "#eab345");
    foil.addColorStop(0.35, "#fff2bc");
    foil.addColorStop(0.68, "#eebc57");
    foil.addColorStop(1, "#ffebad");
    ctx.fillStyle = foil;
  } else {
    ctx.fillStyle = "#efedff";
  }
  ctx.fillRect(0, 0, 440, height);
  ctx.fillStyle = "#fffefa";
  ctx.beginPath();
  ctx.moveTo(28, 22);
  for (let x = 28; x < 412; x += 12) {
    ctx.lineTo(x + 6, 28);
    ctx.lineTo(x + 12, 22);
  }
  ctx.lineTo(412, height - 22);
  for (let x = 412; x > 28; x -= 12) {
    ctx.lineTo(x - 6, height - 28);
    ctx.lineTo(x - 12, height - 22);
  }
  ctx.fill();
  if (gold) {
    const header = ctx.createLinearGradient(0, 32, 0, headerBottom);
    header.addColorStop(0, "#fff0bc");
    header.addColorStop(1, "#fffefa");
    ctx.fillStyle = header;
    ctx.fillRect(28, 32, 384, headerBottom - 32);
    ctx.strokeStyle = "#deae50";
    ctx.strokeRect(36, 35, 368, height - 70);
    ctx.fillStyle = "#bb8119";
    for (const x of [155, 285]) {
      ctx.fillRect(x - 2, 62, 4, 16);
      ctx.fillRect(x - 7, 68, 14, 4);
    }
  }
  ctx.strokeStyle = gold ? "#dfb75f" : "#bcb8cb";
  ctx.setLineDash([5, 5]);
  for (const y of [headerBottom, ...(summary ? [fieldsTop] : []), divider]) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(384, y);
    ctx.stroke();
  }

  drawEmblem(ctx, gold);
  ctx.textAlign = "center";
  ctx.fillStyle = ink;
  ctx.font = '700 28px "Galmuri", monospace';
  ctx.fillText("야생", 220, 130);
  ctx.fillStyle = accent;
  ctx.font = '700 15px "Pretendard", sans-serif';
  ctx.fillText(subtitle, 220, 158);
  if (editionLabel) ctx.fillText(editionLabel, 220, 182);
  if (summary) drawStudy(ctx, summary, headerBottom);
  fields.forEach(([label, value], i) => {
    const y = fieldsTop + 41 + i * 42;
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = '500 17px "Pretendard", sans-serif';
    ctx.fillText(label, 59, y);
    ctx.textAlign = "right";
    ctx.fillStyle = label === "좌석 번호" || label === "공부 시간" ? accent : ink;
    ctx.font = '750 19px "Pretendard", sans-serif';
    ctx.fillText(value, 381, y);
  });
  drawQR(ctx, verificationUrl(receipt.id), divider + 12);
  ctx.textAlign = "center";
  ctx.fillStyle = accent;
  ctx.font = '700 18px "Pretendard", sans-serif';
  ctx.fillText("스터디 티켓 확인", 290, divider + 65);
  ctx.fillStyle = muted;
  ctx.font = '500 15px "Pretendard", sans-serif';
  ctx.fillText("QR 코드를 스캔하세요", 290, divider + 91);
  ctx.fillStyle = ink;
  ctx.font = "bold 15px monospace";
  ctx.fillText(`NO. ${ticket}`, 290, divider + 121);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("스터디 티켓을 저장할 수 없어요.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `야생_스터디티켓_${dateText(receipt.startedAt)}_${ticket}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
