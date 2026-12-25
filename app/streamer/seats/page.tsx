import Streamer from "../../../src/streamer";
import { seatSnapshot } from "../../public-data";

export const metadata = { title: "좌석 현황", robots: { index: false, follow: false } };

export default async function SeatBoardPage() {
  return <Streamer board initial={await seatSnapshot()} />;
}
