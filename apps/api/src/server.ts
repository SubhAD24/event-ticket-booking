import { checkSmsSettings } from "./verification/cancellationDelivery.ts";
import { createPool } from "./db/pool.ts";
import { createApp } from "./app.ts";

import { loadJwtSecret } from "./identity/login.ts";

if (process.env.VERIFIED_CANCELLATION === "1") checkSmsSettings(process.env);
const jwtSecret = loadJwtSecret(process.env.JWT_SECRET);
const connectionString = process.env.DATABASE_URL;
if (!connectionString)
  throw new Error("Set DATABASE_URL before starting the API");
const port = Number(process.env.PORT ?? 3000);
const pool = createPool(connectionString);
const server = createApp(pool, jwtSecret).listen(port, "127.0.0.1");
server.once("error", (error: NodeJS.ErrnoException) => {
  console.error(
    error.code === "EADDRINUSE"
      ? "Port " +
          port +
          " is already in use. Stop the previous Ticket API before restarting."
      : error.message,
  );
  process.exitCode = 1;
  void pool.end();
});
server.once("listening", () => {
  console.log("Ticket API listening at http://127.0.0.1:" + port);
});
function stop() {
  server.close(() => {
    void pool.end();
  });
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
