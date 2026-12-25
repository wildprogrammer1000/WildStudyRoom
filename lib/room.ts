import type { Notice } from "./management.ts";

export const CAPACITY = 24;
export const VIP_SEATS = [1, 2, 3];
export const DURATIONS = [30, 60, 90, 120, 180, 240] as const;
export const EXTENSION_MINUTES = [30, 60, 120] as const;
export const MAX_VISIT_MINUTES = 12 * 60;
export const HISTORY_PAGE_SIZE = 20;

export type StudyMode = "study" | "rest";

export type Receipt = {
  id: string;
  seat: number;
  /** Edition at admission, independent of future changes to the seat map. */
  edition: "gold" | null;
  /** Total booked time, including extensions. */
  minutes: number;
  extendedMinutes: number;
  extensionCount: number;
  startedAt: number;
  endsAt: number;
  /** Null for both active sessions and sessions that ran to their scheduled end. */
  leftAt: number | null;
  /** Finished breaks. Null means the receipt predates mode tracking. */
  restMs: number | null;
  /** If still resting at checkout, the last break runs only up to the actual exit. */
  restStartedAt: number | null;
  modeRevision: number;
};

// A break pauses only the study clock, never the seat reservation.
export function visitTimes(receipt: Receipt, now: number) {
  const end = Math.min(now, receipt.leftAt ?? receipt.endsAt);
  const total = Math.max(0, end - receipt.startedAt);
  const currentBreak = Math.max(0, end - (receipt.restStartedAt ?? end));
  const rest = Math.min(total, (receipt.restMs ?? 0) + currentBreak);
  return { total, study: total - rest, rest };
}

export type SeatInfo = {
  seat: number;
  endsAt: number;
  /** Opaque per-visit marker, not a receipt or authentication token. */
  visit: string;
  /** Optional public message; never included in the receipt itself. */
  status?: string;
};

export type SeatSnapshot = { now: number; seats?: SeatInfo[]; todayUsers?: number; notices?: Notice[] };

export type Cheer = {
  id: string;
  message: string;
  sentAt: number;
  fromSeat: number | null;
};

export type RoomEvent =
  | { type: "room"; now: number; seats: SeatInfo[]; todayUsers: number; self?: true }
  | { type: "notices"; now: number; notices: Notice[] }
  | { type: "cheer" | "profile" | "inquiry" };

export type RoomState = {
  now: number;
  /** Four-digit display number only. Not an identifier or session credential. */
  guest: string;
  nickname?: string;
  notices?: Notice[];
  todayUsers: number;
  occupied: number[];
  seats: SeatInfo[];
  cheers: Cheer[];
  active: Receipt | null;
  /** Only returned to the guest who successfully checked out. */
  checkedOut?: Receipt;
};

export type HistoryPage = {
  items: Receipt[];
  count: number;
  /** Net study time across all visits, excluding breaks. */
  totalMs: number;
  now: number;
};
