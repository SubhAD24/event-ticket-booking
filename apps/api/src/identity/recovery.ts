import { fail } from "../http.ts";
import express from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { recoveryUser, resetWithProof } from "./recovery.repo.ts";

import { issueCode, discardVerification } from "../verification/codes.ts";
import type { Delivery } from "../verification/delivery.ts";

export const proof = z.strictObject({
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});
const emailBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email(),
});
export function recoveryRoutes(pool: Pool, secret: Uint8Array, send: Delivery) {
  const router = express.Router();
  router.post("/forgot-password", async (req, res) => {
    const parsed = emailBody.safeParse(req.body);
    if (!parsed.success) {
      fail(res, 400, "INVALID_INPUT", "Enter a valid email address.");
      return;
    }
    const user = await recoveryUser(pool, parsed.data.email);
    if (user) {
      const challenge = await issueCode(
        pool,
        secret,
        user.id,
        "reset",
        user.email,
        0,
      );
      if (challenge) {
        // Respond uniformly; failed delivery invalidates only this issue.
        void send({
          channel: "email",
          to: user.email,
          ...challenge,
          quantity: 0,
        })
          .catch(async () => {
            await discardVerification(pool, challenge.id);
            console.error("Password recovery delivery failed");
          })
          .catch(() => console.error("Password recovery cleanup failed"));
      }
    }
    res
      .set("Cache-Control", "no-store")
      .status(202)
      .json({ message: "If the account exists, check your email for a code." });
  });
  router.post("/reset-password", async (req, res) => {
    const input = emailBody
      .extend({
        code: z.string().regex(/^\d{6}$/),
        password: z.string().min(12).max(128),
      })
      .safeParse(req.body);
    if (!input.success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Enter the six-digit code and a password of 12–128 characters.",
      );
      return;
    }
    const { email, code, password } = input.data;
    const success = await resetWithProof(pool, secret, email, code, password);
    if (!success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Invalid or expired code. Request another code.",
      );
      return;
    }
    res.sendStatus(204);
  });
  return router;
}
