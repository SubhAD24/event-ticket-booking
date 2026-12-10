import express from "express";
import type { ErrorRequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { registerCustomer, registrationBody } from "./identity/register.ts";

export function createApp(pool: Pool) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    next();
  });
  app.post("/api/auth/register", rateLimit({
    windowMs: 60_000, limit: 20,
    handler: (_req, res) => {
      res.status(429).json({ error: { code: "RATE_LIMITED", message: "Try again later.", requestId: res.locals.requestId } });
    },
  }), express.json({ limit: "8kb" }), async (req, res) => {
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
  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.type === "entity.parse.failed" ? 400 : error.type === "entity.too.large" ? 413 : 500;
    const code = status === 500 ? "INTERNAL_ERROR" : "INVALID_BODY";
    res.status(status).json({ error: { code, message: status === 500 ? "Request failed." : "Invalid request body.", requestId: res.locals.requestId } });
  };
  app.use(handleError);
  return app;
}
