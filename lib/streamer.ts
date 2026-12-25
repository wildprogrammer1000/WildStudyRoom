export const STREAMER = "/live";
export const SEAT_BOARD = STREAMER + "/seats";

// Keep existing OBS browser sources working without linking to them from the kiosk.
export function previousSource(path: string) {
  const clean = path.replace(/\/$/, "");
  if (clean === "/streamer") return STREAMER;
  if (clean === "/streamer/seats" || clean === "/seats") return SEAT_BOARD;
}
