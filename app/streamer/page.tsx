import Streamer from "../../src/streamer";
import { seatSnapshot } from "../public-data";

export const metadata = { title: "방송 화면", robots: { index: false, follow: false } };

export default async function StreamerPage() {
  return <Streamer board={false} initial={await seatSnapshot()} />;
}
