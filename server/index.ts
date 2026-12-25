import { createRoomServer } from "./http.ts";

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || "13500");
const server = createRoomServer({
  databasePath: process.env.DATABASE_PATH || "./data/room.sqlite",
  publicOrigin: process.env.PUBLIC_ORIGIN,
});
server.listen(port, host, () => console.log(`WildStudyRoom listening on http://${host}:${port}`));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close();
    // EventSource connections may otherwise keep the process open forever.
    setTimeout(() => server.closeAllConnections(), 1_500).unref();
  });
}
