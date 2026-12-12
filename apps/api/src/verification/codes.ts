import {
  randomInt,
  randomUUID,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import type { Pool, PoolClient } from "pg";

function digest(secret: Uint8Array, id: string, code: string) {
  return createHmac("sha256", secret)
    .update(id + ":" + code)
    .digest();
}
export async function issueCode(
  pool: Pool,
  secret: Uint8Array,
  user: string,
  scope: string,
  destination: string,
  quantity: number,
) {
  const id = randomUUID(),
    code = String(randomInt(1000000)).padStart(6, "0");
  const result = await pool.query(
    `INSERT INTO verification_codes(id,user_id,scope,destination,quantity,digest,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '10 minutes')
    ON CONFLICT(user_id,scope) DO UPDATE SET id=excluded.id,destination=excluded.destination,
    quantity=excluded.quantity,digest=excluded.digest,expires_at=excluded.expires_at,attempts=0,issued_at=clock_timestamp()
    WHERE verification_codes.issued_at < clock_timestamp()-interval '60 seconds' RETURNING id`,
    [id, user, scope, destination, quantity, digest(secret, id, code)],
  );
  return result.rowCount ? { id, code } : null;
}
export async function consumeCode(
  tx: PoolClient,
  secret: Uint8Array,
  user: string,
  scope: string,
  id: string,
  code: string,
) {
  const { rows } = await tx.query(
    `UPDATE verification_codes SET attempts=attempts+1 WHERE id=$1 AND user_id=$2 AND scope=$3
    AND attempts<5 AND expires_at>clock_timestamp() RETURNING digest,destination,quantity`,
    [id, user, scope],
  );
  if (!rows[0] || !timingSafeEqual(rows[0].digest, digest(secret, id, code)))
    return null;
  await tx.query("DELETE FROM verification_codes WHERE id=$1", [id]);
  return rows[0] as { destination: string; quantity: number };
}

export function discardVerification(pool: Pool, id: string) {
  return pool.query("DELETE FROM verification_codes WHERE id=$1", [id]);
}
