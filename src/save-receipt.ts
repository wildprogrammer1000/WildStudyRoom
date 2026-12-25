import QRCode from "qrcode";
import type { Receipt } from "../lib/room";
import { dateText, timeText, pad, duration, elapsed } from "./time.ts";

const ink = "#292746";
const violet = "#7054e9";
const muted = "#66627e";

function drawCat(ctx: CanvasRenderingContext2D) {
  const pixels = [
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
  pixels.forEach((line, y) =>
    [...line].forEach((pixel, x) => {
      if (pixel === ".") return;
      ctx.fillStyle = pixel === "y" ? "#ffdc65" : pixel === "p" ? "#ffaca6" : "#232037";
      ctx.fillRect(192 + x * 4, 52 + y * 4, 4, 4);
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
  const ticket = id.slice(0, 8).toUpperCase();
  const end = leftAt ?? endsAt;
  const done = leftAt != null || now >= end;
  const fields = [
    ["이용 날짜", dateText(startedAt)],
    ["좌석 번호", pad(seat) + "번"],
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
  if (done) fields.push(["공부 시간", elapsed(end - startedAt)]);
  return { ticket, fields };
}

export async function saveReceipt(receipt: Receipt, now: number): Promise<void> {
  const { ticket, fields } = ticketData(receipt, now);

  await Promise.all([
    document.fonts.load('700 28px "Galmuri"', "야생"),
    document.fonts.load('700 18px "Pretendard"', "이용권 01"),
  ]);
  const canvas = document.createElement("canvas");
  const divider = 210 + fields.length * 42;
  const height = divider + 203;
  canvas.width = 440 * 3;
  canvas.height = height * 3;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("영수증 이미지를 만들 수 없어요.");
  ctx.scale(3, 3);
  ctx.fillStyle = "#efedff";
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
  ctx.strokeStyle = "#bcb8cb";
  ctx.setLineDash([5, 5]);
  for (const y of [183, divider]) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(384, y);
    ctx.stroke();
  }

  drawCat(ctx);
  ctx.textAlign = "center";
  ctx.fillStyle = ink;
  ctx.font = '700 28px "Galmuri", monospace';
  ctx.fillText("야생", 220, 130);
  ctx.fillStyle = violet;
  ctx.font = '700 15px "Pretendard", sans-serif';
  ctx.fillText("온라인 스터디카페 · 공부 영수증", 220, 158);
  fields.forEach(([label, value], i) => {
    const y = 224 + i * 42;
    ctx.textAlign = "left";
    ctx.fillStyle = muted;
    ctx.font = '500 17px "Pretendard", sans-serif';
    ctx.fillText(label, 59, y);
    ctx.textAlign = "right";
    ctx.fillStyle = label === "좌석 번호" || label === "공부 시간" ? violet : ink;
    ctx.font = '750 19px "Pretendard", sans-serif';
    ctx.fillText(value, 381, y);
  });
  drawQR(ctx, verificationUrl(receipt.id), divider + 12);
  ctx.textAlign = "center";
  ctx.fillStyle = violet;
  ctx.font = '700 18px "Pretendard", sans-serif';
  ctx.fillText("공부 기록 확인", 290, divider + 65);
  ctx.fillStyle = muted;
  ctx.font = '500 15px "Pretendard", sans-serif';
  ctx.fillText("QR 코드를 스캔하세요", 290, divider + 91);
  ctx.fillStyle = ink;
  ctx.font = "bold 15px monospace";
  ctx.fillText(`NO. ${ticket}`, 290, divider + 121);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("영수증을 저장할 수 없어요.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `야생스터디카페_${dateText(receipt.startedAt)}_${ticket}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
