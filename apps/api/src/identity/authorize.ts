import type { RequestHandler } from "express";
import { errors, jwtVerify } from "jose";
import type { Pool } from "pg";

export const tokenIssuer = "ticket-api";
export const tokenAudience = "ticket-web";

export function requireUser(pool: Pool, secret: Uint8Array, requiredRole?: "admin"): RequestHandler {
  return async (req, res, next) => {
    const requestId = res.locals.requestId;
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "")?.[1];
    const unauthorized = () => res.set("WWW-Authenticate", "Bearer").status(401).json({
      error: { code: "UNAUTHORIZED", message: "Sign in with a valid access token.", requestId },
    });
    if (!token) { unauthorized(); return; }
    let userId: string;
    let version: unknown;
    try {
      const { payload } = await jwtVerify(token, secret, {
        algorithms: ["HS256"], issuer: tokenIssuer, audience: tokenAudience,
        requiredClaims: ["sub", "exp", "iat"], typ: "JWT",
      });
      if (typeof payload.sub !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.sub)) {
        unauthorized(); return;
      }
      userId = payload.sub;
      version = payload.ver ?? 0;
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) throw error;
      unauthorized(); return;
    }
    const { rows } = await pool.query("SELECT role,session_version FROM users WHERE id=$1", [userId]);
    if (!rows.length || version !== rows[0].session_version) { unauthorized(); return; }
    if (requiredRole && rows[0].role !== requiredRole) {
      res.status(403).json({ error: { code: "ADMIN_REQUIRED", message: "An admin account is required.", requestId } });
      return;
    }
    res.locals.userId = userId;
    next();
  };
}
