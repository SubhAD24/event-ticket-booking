import type { Pool, PoolClient } from "pg";

export async function withTransaction<T>(pool: Pool, run: (tx: PoolClient) => Promise<T>): Promise<T> {
  const tx = await pool.connect();
  let discard = false;
  try {
    await tx.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await tx.query("SET LOCAL lock_timeout = '3s'");
    await tx.query("SET LOCAL statement_timeout = '5s'");
    const value = await run(tx);
    await tx.query("COMMIT");
    return value;
  } catch (error) {
    try { await tx.query("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    tx.release(discard);
  }
}
