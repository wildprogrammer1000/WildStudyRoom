import type { Receipt } from "../lib/room";
import { dateText, timeText, pad, duration, elapsed } from "./time";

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

// Code 39 start/stop and the hexadecimal digits of the printed receipt number.
export function barcode(ticket: string) {
  const patterns = [
    "121121211",
    "111221211",
    "211211112",
    "112211112",
    "212211111",
    "111221112",
    "211221111",
    "112221111",
    "111211212",
    "211211211",
    "112211211",
    "211112112",
    "112112112",
    "212112111",
    "111122112",
    "211122111",
    "112122111",
  ];
  const bars: { x: number; width: number }[] = [];
  let x = 0;
  for (const char of `*${ticket}*`) {
    const widths = patterns["*0123456789ABCDEF".indexOf(char)];
    for (let i = 0; i < widths.length; i++) {
      const width = Number(widths[i]) * 2;
      if (i % 2 === 0) bars.push({ x, width });
      x += width;
    }
    x += 2;
  }
  return bars;
}

export function ticketData(receipt: Receipt, now: number) {
  const { id, seat, minutes, startedAt, endsAt, leftAt } = receipt;
  const ticket = id.slice(0, 8).toUpperCase();
  const end = leftAt ?? endsAt;
  const done = leftAt != null || now >= end;
  const fields = [
    ["이용 날짜", dateText(startedAt)],
    ["좌석 번호", pad(seat) + "번"],
    ["이용권", duration(minutes)],
    ["입실 시간", timeText(startedAt)],
    [done ? "퇴실 시간" : "퇴실 예정", timeText(end, startedAt)],
  ];
  if (done) fields.push(["공부 시간", elapsed(end - startedAt)]);
  return { ticket, fields };
}

export async function saveReceipt(receipt: Receipt, now: number): Promise<void> {
  const { ticket, fields } = ticketData(receipt, now);

  await Promise.all([
    document.fonts.load('700 28px "Galmuri"', "WildWebCam"),
    document.fonts.load('700 18px "Pretendard"', "이용권 01"),
  ]);
  const canvas = document.createElement("canvas");
  const divider = 210 + fields.length * 42;
  const height = divider + 158;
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
  ctx.fillText("WildWebCam", 220, 130);
  ctx.fillStyle = violet;
  ctx.font = "bold 14px monospace";
  ctx.fillText("S T U D Y   R E C E I P T", 220, 158);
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
  ctx.fillStyle = ink;
  for (const { x, width } of barcode(ticket)) ctx.fillRect(91 + x, divider + 27, width, 44);
  ctx.textAlign = "center";
  ctx.font = "bold 15px monospace";
  ctx.fillText(`NO. ${ticket}`, 220, divider + 99);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("영수증을 저장할 수 없어요.");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `WildWebCam_${dateText(receipt.startedAt)}_${ticket}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
