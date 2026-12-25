import "server-only";
import type { Receipt, SeatSnapshot } from "../lib/room";

// Read only public data via the existing API. Never forward request cookies or
// use a browser-supplied Host header as a server-side fetch destination.
async function readPublic<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(new URL(path, process.env.ROOM_INTERNAL_ORIGIN), {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) return (await response.json()) as T;
  } catch {
    // The browser retries on mount if the initial read was unavailable.
  }
  return null;
}

export async function seatSnapshot() {
  return (await readPublic<SeatSnapshot>("/api/seats")) ?? { now: Date.now(), seats: undefined };
}

export function publicReceipt(id: string) {
  return readPublic<{ receipt: Receipt; now: number }>("/api/verify/" + encodeURIComponent(id));
}
