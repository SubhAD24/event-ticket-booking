import { staffRegistrationRoutes } from "./identity/staffRegistration.ts";
import { recoveryRoutes } from "./identity/recovery.ts";
import { deliver, type Delivery } from "./verification/delivery.ts";
import { bookingsRoutes } from "./bookings/bookings.routes.ts";
import { eventRoutes } from "./events/event.routes.ts";
import express from "express";
import type { ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { registerCustomer, registrationBody } from "./identity/register.ts";

import { authenticate, loginBody } from "./identity/login.ts";

export function createApp(pool: Pool, jwtSecret: Uint8Array, send: Delivery = deliver, verifiedCancellation = process.env.VERIFIED_CANCELLATION === "1") {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    next();
  });
  app.use("/api/auth", rateLimit({
    windowMs: 60_000, limit: 20,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Try again later.", requestId: res.locals.requestId } });
    },
  }), express.json({ limit: "8kb" }));
  app.post("/api/auth/register", async (req, res) => {
    const requestId = res.locals.requestId;
    const parsed = registrationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Supply only a valid email and a password of 12–128 characters.", requestId } });
      return;
    }
    const user = await registerCustomer(pool, parsed.data);
    if (!user) {
      res.status(409).json({ error: { code: "EMAIL_IN_USE", message: "This email is already registered.", requestId } });
      return;
    }
    res.status(201).json({ user });
  });
  app.post("/api/auth/login", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const requestId = res.locals.requestId;
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Supply an email and password.", requestId } });
      return;
    }
    const accessToken = await authenticate(pool, parsed.data, jwtSecret);
    if (!accessToken) {
      res.status(401).json({ error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password.", requestId } });
      return;
    }
    res.json({ accessToken, tokenType: "Bearer", expiresIn: 3600 });
  });
  app.use("/api/auth", staffRegistrationRoutes(pool,jwtSecret));
  app.use("/api/auth", recoveryRoutes(pool,jwtSecret,send));
  app.use("/api/events", eventRoutes(pool, jwtSecret));
  app.use("/api/bookings", bookingsRoutes(pool, jwtSecret, send, verifiedCancellation));
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.type === "entity.parse.failed" ? 400 : error.type === "entity.too.large" ? 413 : 500;
    const code = status === 500 ? "INTERNAL_ERROR" : "INVALID_BODY";
    res.status(status).json({ error: { code, message: status === 500 ? "Request failed." : "Invalid request body.", requestId: res.locals.requestId } });
  };
  app.use(handleError);
  return app;
}
