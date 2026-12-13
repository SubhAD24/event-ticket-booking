import { createApp } from "./app.ts";
import { createPool } from "./db/pool.ts";
import { loadJwtSecret } from "./identity/login.ts";
import { checkSmsSettings } from "./verification/cancellationDelivery.ts";

if (process.env.VERIFIED_CANCELLATION === "1") {
  checkSmsSettings(process.env);
}

const jwtSecret = loadJwtSecret(process.env.JWT_SECRET);
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("Set DATABASE_URL before starting the API");
}

const port = Number(process.env.PORT ?? 3000);
const host = process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1";
const pool = createPool(connectionString);
const server = createApp(pool, jwtSecret).listen(port, host);

server.once("listening", () => {
  console.log(`Ticket API listening at http://${host}:${port}`);
});

server.once("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the previous Ticket API before restarting.`);
  } else {
    console.error(error.message);
  }

  process.exitCode = 1;
  void pool.end();
});

function stop() {
  server.close(() => {
    void pool.end();
  });
}

process.once("SIGINT", stop);
process.once("SIGTERM", stop);