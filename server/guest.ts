// Only this four-digit label is public. It may collide, so ownership and
// preferences always use the full server-side key instead.
export function guestNumber(key: string) {
  return String(Number.parseInt(key.slice(0, 8), 16) % 10000).padStart(4, "0");
}
