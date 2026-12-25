import { DAY_MS, KST_OFFSET_MS, startOfKoreanDay } from "./kst.ts";

export const periods = {
  daily: { label: "일간", limit: 10 },
  weekly: { label: "주간", limit: 20 },
  monthly: { label: "월간", limit: 30 },
} as const;
export type Period = keyof typeof periods;

export function periodBounds(period: Period, now: number) {
  const today = startOfKoreanDay(now);
  const date = new Date(today + KST_OFFSET_MS);
  if (period === "monthly") {
    const first = (offset: number) =>
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1) - KST_OFFSET_MS;
    return { start: first(0), end: first(1) };
  }
  if (period === "weekly") {
    const start = today - ((date.getUTCDay() + 6) % 7) * DAY_MS;
    return { start, end: start + 7 * DAY_MS };
  }
  return { start: today, end: today + DAY_MS };
}

export type Rankings = {
  period: Period;
  start: number;
  end: number;
  now: number;
  count: number;
  entries: { rank: number; guest: string; nickname?: string; seconds: number; mine: boolean }[];
  me: { rank: number | null; seconds: number; gap: number | null };
};
