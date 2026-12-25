export const CAPACITY = 24;
export const DURATIONS = [30, 60, 90, 120, 180, 240] as const;
export const EXTENSION_MINUTES = [30, 60, 120] as const;
export const MAX_VISIT_MINUTES = 12 * 60;
export const HISTORY_PAGE_SIZE = 20;

export type Receipt = {
  id: string;
  seat: number;
  /** Total booked time, including extensions. */
  minutes: number;
  extendedMinutes: number;
  extensionCount: number;
  startedAt: number;
  endsAt: number;
  /** Null for both active sessions and sessions that ran to their scheduled end. */
  leftAt: number | null;
};

export type SeatInfo = {
  seat: number;
  endsAt: number;
  /** Opaque per-visit marker, not a receipt or authentication token. */
  visit: string;
  /** Optional public message; never included in the receipt itself. */
  status?: string;
};

export type SeatSnapshot = { now: number; seats?: SeatInfo[] };

export type Cheer = {
  id: string;
  message: string;
  sentAt: number;
  fromSeat: number | null;
};

export type RoomEvent = { type: "room"; now: number; seats: SeatInfo[]; self?: true } | { type: "cheer" };

export type RoomState = {
  now: number;
  /** Four-digit display number only. Not an identifier or session credential. */
  guest: string;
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
  totalMs: number;
  now: number;
};
