import type { Pool } from "pg";
import { tokenAudience, tokenIssuer } from "./authorize.ts";
import { SignJWT } from "jose";
import { registrationBody } from "./register.ts";
import { z } from "zod";
import { verifyPassword } from "./password.ts";

export const loginBody = registrationBody.extend({ password: z.string().min(1).max(128) });

export function loadJwtSecret(value: string | undefined): Buffer {
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error("Set JWT_SECRET to 32 random bytes encoded as 64 hex characters");
  }
  return Buffer.from(value, "hex");
}

export async function authenticate(pool: Pool, input: z.infer<typeof loginBody>, secret: Uint8Array) {
  const { rows } = await pool.query("SELECT id, role, password_hash, session_version FROM users WHERE email = $1", [input.email]);
  const user = rows[0];
  const matches = await verifyPassword(input.password, user?.password_hash);
  if (!user || !matches) return null;
  return new SignJWT({ role: user.role, ver:user.session_version })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id).setIssuer(tokenIssuer).setAudience(tokenAudience)
    .setIssuedAt().setExpirationTime("1h").sign(secret);
}
