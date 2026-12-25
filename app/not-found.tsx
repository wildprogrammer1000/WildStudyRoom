import { Brand } from "../src/brand";
export default function NotFound() {
  return (
    <main className="device-connect">
      <section className="panel">
        <Brand />
        <p>요청한 페이지를 찾을 수 없어요.</p>
        <a href="/">스터디카페로 돌아가기</a>
      </section>
    </main>
  );
}
