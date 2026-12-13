import { fail } from "../http.ts";
import express from "express";
import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { requireUser } from "./authorize.ts";
import {
  issueInvitation,
  insertAdmin,
  redeemInvitation,
} from "./staff.repo.ts";
import { registrationBody } from "./register.ts";

import { z } from "zod";

const inviteBody = registrationBody.pick({ email: true });
const signupBody = registrationBody.extend({
  invitation: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{32}$/),
});
export function staffRegistrationRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  const db = new URL(pool.options.connectionString ?? "file:///missing");
  const reviewerSignup =
    process.env.ALLOW_OPEN_ADMIN_SIGNUP === "1" ||
    (process.env.REVIEWER_ADMIN_SIGNUP === "1" &&
      process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) &&
      ["/tickets_test", "/tickets_demo"].includes(db.pathname));
  router.get("/admin-registration-mode", (_req, res) => {
    res
      .set("Cache-Control", "no-store")
      .json({ mode: reviewerSignup ? "reviewer" : "invitation" });
  });
  router.post(
    "/admin-invitations",
    requireUser(pool, secret, "admin"),
    async (req, res) => {
      const parsed = inviteBody.safeParse(req.body);
      if (!parsed.success) {
        fail(res, 400, "INVALID_INPUT", "Enter a valid email address.");
        return;
      }
      const { email } = parsed.data;
      const invitation = randomBytes(24).toString("base64url");
      const result = await issueInvitation(
        pool,
        email,
        invitation,
        res.locals.userId,
      );
      if (!result.rowCount) {
        fail(res, 409, "CONFLICT", "An account already uses this email.");
        return;
      }
      res
        .set("Cache-Control", "no-store")
        .status(201)
        .json({ email, invitation, expiresAt: result.rows[0].expiresAt });
    },
  );
  router.post("/admin-register", async (req, res) => {
    if (reviewerSignup && req.body?.invitation === undefined) {
      const parsed = registrationBody.safeParse(req.body);
      if (!parsed.success) {
        fail(
          res,
          400,
          "INVALID_INPUT",
          "Enter a valid email and a password of 12–128 characters.",
        );
        return;
      }
      const { email, password } = parsed.data;
      const result = await insertAdmin(pool, email, password);
      if (!result.rowCount) {
        fail(
          res,
          409,
          "CONFLICT",
          "An account already uses this email. Use a fresh reviewer email.",
        );
        return;
      }
      res
        .status(201)
        .json({ message: "Admin account created. Sign in to continue." });
      return;
    }
    const parsed = signupBody.safeParse(req.body);
    if (!parsed.success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Enter the invited email, invitation code and a 12–128 character password.",
      );
      return;
    }
    const { email, invitation, password } = parsed.data;
    const created = await redeemInvitation(pool, email, invitation, password);
    if (!created) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Invitation unavailable. Ask an administrator for a new invitation.",
      );
      return;
    }
    res
      .status(201)
      .json({ message: "Admin account created. Sign in to continue." });
  });
  return router;
}
