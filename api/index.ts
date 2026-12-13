import type { Request, Response } from "express";
import { createPool } from "../apps/api/src/db/pool.ts";
import { createApp } from "../apps/api/src/app.ts";
import { loadJwtSecret } from "../apps/api/src/identity/login.ts";
import { checkSmsSettings } from "../apps/api/src/verification/cancellationDelivery.ts";

let cachedHandler: ((req: Request, res: Response) => unknown) | null = null;

function getHandler() {
  if (cachedHandler) return cachedHandler;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  if (process.env.VERIFIED_CANCELLATION === "1") {
    checkSmsSettings(process.env);
  }
  const jwtSecret = loadJwtSecret(process.env.JWT_SECRET);
  const pool = createPool(connectionString);
  cachedHandler = createApp(pool, jwtSecret);
  return cachedHandler;
}

export default function handler(req: Request, res: Response) {
  const app = getHandler();
  if (!app) {
    res.status(503).json({
      error: {
        code: "DATABASE_NOT_CONFIGURED",
        message: "Set DATABASE_URL and JWT_SECRET in your Vercel project environment variables.",
      },
    });
    return;
  }
  return app(req, res);
}
