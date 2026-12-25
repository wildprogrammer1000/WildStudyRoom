// Run from the server console, not through an HTTP route.
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(process.env.DATABASE_PATH || "./data/room.sqlite", { readOnly: true });
try {
  const admin = db.prepare("SELECT setup_code FROM administrators WHERE username='admin'").get();
  console.log(admin?.setup_code ?? "관리자 초기 설정이 이미 완료되었습니다.");
} finally {
  db.close();
}
