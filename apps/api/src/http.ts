import type { Response } from "express";
import { rateLimit } from "express-rate-limit";

export function fail(
  res: Response,
  status: number,
  code: string,
  message: string,
) {
  return res
    .status(status)
    .json({ error: { code, message, requestId: res.locals.requestId } });
}

export function limitRequests(limit: number, windowMs = 60000) {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) =>
      fail(res, 429, "RATE_LIMITED", "Too many requests. Try again later."),
  });
}
