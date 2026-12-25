import Admin from "../../src/admin";
import "../../src/admin.css";

export const metadata = { title: "관리자 | 야생", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <Admin />;
}
