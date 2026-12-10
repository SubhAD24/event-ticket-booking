import pg from "pg";
import { createApp } from "./app.ts";

import { loadJwtSecret } from "./identity/login.ts";

const jwtSecret = loadJwtSecret(process.env.JWT_SECRET);
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL before starting the API");
const port = Number(process.env.PORT ?? 3000);
const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10000 });
const server = createApp(pool, jwtSecret).listen(port, "127.0.0.1", () => {
  console.log("Ticket API listening at http://127.0.0.1:" + port);
});
function stop() {
  server.close(() => { void pool.end(); });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
