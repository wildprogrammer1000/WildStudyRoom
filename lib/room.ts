export const CAPACITY = 24;
export const DURATIONS = [30, 60, 90, 120, 180, 240] as const;
export const HISTORY_PAGE_SIZE = 20;

export type Receipt = {
  id: string;
  seat: number;
  minutes: number;
  startedAt: number;
  endsAt: number;
  /** Null for both active sessions and sessions that ran to their scheduled end. */
  leftAt: number | null;
};

export type RoomState = {
  now: number;
  /** Four-digit display number only. Not an identifier or session credential. */
  guest: string;
  occupied: number[];
  active: Receipt | null;
};

export type HistoryPage = {
  items: Receipt[];
  count: number;
  totalMs: number;
  now: number;
};
