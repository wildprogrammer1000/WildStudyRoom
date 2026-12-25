import { createRoomServer } from "./http.ts";

const dev = process.argv.includes("--dev");
const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || (dev ? "5173" : "13500"));

// Keep SSR reads on this process even behind a TLS reverse proxy.
process.env.ROOM_INTERNAL_ORIGIN = `http://127.0.0.1:${port}`;
Object.assign(process.env, { NODE_ENV: dev ? "development" : "production" });
const { default: next } = await import("next");
const frontend = next({ dev, hostname: host, port });
await frontend.prepare();
const server = createRoomServer({
  databasePath: process.env.DATABASE_PATH || "./data/room.sqlite",
  publicOrigin: process.env.PUBLIC_ORIGIN,
  dev,
  frontend: frontend.getRequestHandler(),
});
server.listen(port, host, () => console.log(`WildStudyRoom listening on http://${host}:${port}`));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close(() => void frontend.close());
    setTimeout(() => server.closeAllConnections(), 1_500).unref();
  });
}
