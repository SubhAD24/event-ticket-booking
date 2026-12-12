import express from "express";
import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { requireUser } from "./authorize.ts";
import { hashPassword } from "./password.ts";
import { registrationBody } from "./register.ts";
import { withTransaction } from "../db/withTransaction.ts";
import { z } from "zod";

const inviteBody = registrationBody.pick({ email: true });
const signupBody = registrationBody.extend({ invitation: z.string().trim().regex(/^[A-Za-z0-9_-]{32}$/) });
const digest = (value: string) => createHash("sha256").update(value).digest();

export function staffRegistrationRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  const db = new URL(pool.options.connectionString ?? "file:///missing");
  const reviewerSignup = process.env.REVIEWER_ADMIN_SIGNUP === "1" && process.env.NODE_ENV !== "production"
    && ["localhost","127.0.0.1","[::1]"].includes(db.hostname) && ["/tickets_test","/tickets_demo"].includes(db.pathname);
  router.get("/admin-registration-mode", (_req,res) => {
    res.set("Cache-Control","no-store").json({mode:reviewerSignup ? "reviewer" : "invitation"});
  });
  router.post("/admin-invitations", requireUser(pool, secret, "admin"), async (req, res) => {
    const parsed = inviteBody.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({error:{message:"Enter a valid email address."}}); return; }
    const {email} = parsed.data;
    const invitation = randomBytes(24).toString("base64url");
    const result = await pool.query(`INSERT INTO staff_invitations(email,digest,issuer,expires_at)
      SELECT $1,$2,$3,clock_timestamp()+interval '24 hours' WHERE NOT EXISTS (SELECT 1 FROM users WHERE email=$1)
      ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,issuer=excluded.issuer,expires_at=excluded.expires_at
      RETURNING expires_at AS "expiresAt"`,[email,digest(invitation),res.locals.userId]);
    if (!result.rowCount) { res.status(409).json({error:{message:"An account already uses this email."}}); return; }
    res.set("Cache-Control","no-store").status(201).json({email,invitation,expiresAt:result.rows[0].expiresAt});
  });
  router.post("/admin-register",async (req,res)=>{
    if (reviewerSignup && req.body?.invitation === undefined) {
      const parsed=registrationBody.safeParse(req.body);
      if (!parsed.success) {res.status(400).json({error:{message:"Enter a valid email and a password of 12–128 characters."}});return;}
      const {email,password}=parsed.data;
      const result=await pool.query(`INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin')
        ON CONFLICT(email) DO NOTHING RETURNING id`,[email,await hashPassword(password)]);
      if (!result.rowCount) {res.status(409).json({error:{message:"An account already uses this email. Use a fresh reviewer email."}});return;}
      res.status(201).json({message:"Admin account created. Sign in to continue."});
      return;
    }
    const parsed=signupBody.safeParse(req.body);
    if (!parsed.success) {res.status(400).json({error:{message:"Enter the invited email, invitation code and a 12–128 character password."}});return;}
    const {email,invitation,password}=parsed.data;
    const created=await withTransaction(pool,async tx=>{
      const claimed=await tx.query(`DELETE FROM staff_invitations i USING users issuer
        WHERE i.email=$1 AND i.digest=$2 AND i.expires_at>clock_timestamp()
        AND issuer.id=i.issuer AND issuer.role='admin' RETURNING i.email`,[email,digest(invitation)]);
      if (!claimed.rowCount) return false;
      const user=await tx.query(`INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin')
        ON CONFLICT(email) DO NOTHING RETURNING id`,[email,await hashPassword(password)]);
      return !!user.rowCount;
    });
    if (!created) {res.status(400).json({error:{message:"Invitation unavailable. Ask an administrator for a new invitation."}});return;}
    res.status(201).json({message:"Admin account created. Sign in to continue."});
  });
  return router;
}
