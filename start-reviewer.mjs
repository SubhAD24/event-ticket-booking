// Start the API for a reviewer working on the local demo database.
import { randomBytes } from "node:crypto";

const env = process.env;
env.DATABASE_URL ||= "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test";
const db = new URL(env.DATABASE_URL);
const local = ["localhost", "127.0.0.1", "[::1]"].includes(db.hostname);
if (env.NODE_ENV === "production" || !local || !["/tickets_demo", "/tickets_test"].includes(db.pathname)) {
  throw new Error("Reviewer startup requires a local tickets_demo or tickets_test database in development.");
}
env.REVIEWER_ADMIN_SIGNUP = "1";
env.VERIFIED_CANCELLATION ??= "1";
env.OTP_MODE = "local";
env.JWT_SECRET ||= randomBytes(32).toString("hex");
await import("./apps/api/src/server.ts");
