import { KST_OFFSET_MS } from "../lib/kst.ts";

export const pad = (n: number) => String(n).padStart(2, "0");
const kst = (ms: number) => new Date(ms + KST_OFFSET_MS);
export const weekday = (ms: number) => "일월화수목금토"[kst(ms).getUTCDay()];
export function dateText(ms: number) {
  const date = kst(ms);
  const y = date.getUTCFullYear(),
    m = date.getUTCMonth() + 1,
    d = date.getUTCDate();
  return `${y}.${pad(m)}.${pad(d)}`;
}
export const timeText = (ms: number, start = ms) =>
  (dateText(start) !== dateText(ms) ? "다음 날 " : "") + kst(ms).toISOString().slice(11, 16);
export function countdown(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(pad).join(":");
}
export const elapsedClock = (ms: number) => countdown(Math.floor(ms / 1000) * 1000);
export function duration(minutes: number) {
  const h = Math.floor(minutes / 60),
    m = minutes % 60;
  return [h && `${h}시간`, m && `${m}분`].filter(Boolean).join(" ") || "0분";
}
export const elapsed = (ms: number) =>
  ms > 0 && ms < 60000 ? "1분 미만" : duration(Math.floor(ms / 60000));
