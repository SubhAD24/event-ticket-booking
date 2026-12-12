import type { Pool } from "pg";
import { hashPassword } from "./password.ts";
import { withTransaction } from "../db/withTransaction.ts";
import { consumeCode } from "../verification/codes.ts";
export async function recoveryUser(pool: Pool, email: string) {
  return (
    await pool.query("SELECT id,email FROM users WHERE email=$1", [email])
  ).rows[0];
}
export function resetWithProof(
  pool: Pool,
  secret: Uint8Array,
  email: string,
  code: string,
  password: string,
) {
  return withTransaction(pool, async (tx) => {
    const entry = await tx.query(
      "SELECT c.user_id,c.id FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$1 AND c.scope='reset'",
      [email],
    );
    const user = entry.rows[0]?.user_id;
    if (
      !user ||
      !(await consumeCode(tx, secret, user, "reset", entry.rows[0].id, code))
    )
      return false;
    await tx.query(
      "UPDATE users SET password_hash=$2,session_version=session_version+1 WHERE id=$1",
      [user, await hashPassword(password)],
    );
    return true;
  });
}
