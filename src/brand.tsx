import Link from "next/link";

export function Brand() {
  return (
    <h1 className="brand">
      <Link href="/" prefetch={false} aria-label="야생 온라인 스터디카페 홈">
        <img src="/favicon.svg" alt="" />
        <span>
          야생 <small>온라인 스터디카페</small>
        </span>
      </Link>
    </h1>
  );
}
