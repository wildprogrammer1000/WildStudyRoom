export const STREAMER = "/live";
export const TIMER_SOURCE = STREAMER + "/pomodoro";
export const SEAT_BOARD = STREAMER + "/seats";

// Keep existing OBS browser sources working without linking to them from the kiosk.
export function previousSource(path: string) {
  const clean = path.replace(/\/$/, "");
  if (clean === "/streamer") return STREAMER;
  if (clean === "/streamer/pomodoro") return TIMER_SOURCE;
  if (clean === "/streamer/seats" || clean === "/seats") return SEAT_BOARD;
}
