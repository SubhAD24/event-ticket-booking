import type { Pool } from "pg";
import { z } from "zod";
import { hashPassword } from "./password.ts";

export const registrationBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(12).max(128),
});

export async function registerCustomer(pool: Pool, input: z.infer<typeof registrationBody>) {
  const hash = await hashPassword(input.password);
  const result = await pool.query(
    `INSERT INTO users(email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING RETURNING id, email, role`,
    [input.email, hash],
  );
  return result.rows[0];
}
