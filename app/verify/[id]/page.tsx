import { VerifyPage } from "../../../src/verify";
import { publicReceipt } from "../../public-data";

export const metadata = {
  title: "공부 기록 인증",
  description: "온라인 스터디카페 야생에서 발급한 스터디 티켓 한 장의 이용 기록을 확인하세요.",
  robots: { index: false, follow: false },
};

export default async function Verify({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <VerifyPage id={id} initial={await publicReceipt(id)} />;
}
