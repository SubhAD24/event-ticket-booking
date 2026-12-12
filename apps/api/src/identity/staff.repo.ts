import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { hashPassword } from "./password.ts";
import { withTransaction } from "../db/withTransaction.ts";
const digest = (value: string) => createHash("sha256").update(value).digest();

export function issueInvitation(
  pool: Pool,
  email: string,
  invitation: string,
  issuer: string,
) {
  return pool.query(
    `INSERT INTO staff_invitations(email,digest,issuer,expires_at)
      SELECT $1,$2,$3,clock_timestamp()+interval '24 hours' WHERE NOT EXISTS (SELECT 1 FROM users WHERE email=$1)
      ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,issuer=excluded.issuer,expires_at=excluded.expires_at
      RETURNING expires_at AS "expiresAt"`,
    [email, digest(invitation), issuer],
  );
}
export async function insertAdmin(
  db: Pool | PoolClient,
  email: string,
  password: string,
) {
  return db.query(
    `INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin')
        ON CONFLICT(email) DO NOTHING RETURNING id`,
    [email, await hashPassword(password)],
  );
}
export function redeemInvitation(
  pool: Pool,
  email: string,
  invitation: string,
  password: string,
) {
  return withTransaction(pool, async (tx) => {
    const claimed = await tx.query(
      `DELETE FROM staff_invitations i USING users issuer
        WHERE i.email=$1 AND i.digest=$2 AND i.expires_at>clock_timestamp()
        AND issuer.id=i.issuer AND issuer.role='admin' RETURNING i.email`,
      [email, digest(invitation)],
    );
    if (!claimed.rowCount) return false;
    const user = await insertAdmin(tx, email, password);
    return !!user.rowCount;
  });
}
