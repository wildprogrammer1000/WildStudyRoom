import Kiosk from "../src/kiosk";
import { seatSnapshot } from "./public-data";

export default async function Home() {
  return <Kiosk initial={await seatSnapshot()} />;
}
