import type { PoolClient } from "pg";

export async function lockEvent(tx: PoolClient, id: string) {
  const result = await tx.query("SELECT seats_available, ticket_price_minor, archived_at FROM events WHERE id=$1 FOR UPDATE", [id]);
  return result.rows[0];
}

export async function bookingWindow(tx: PoolClient, id: string) {
  const result = await tx.query(`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
    SELECT at::text AS at, starts_at > at AS open FROM events, instant WHERE id=$1`, [id]);
  return result.rows[0];
}

export async function setAvailableSeats(tx: PoolClient, id: string, seats: number) {
  await tx.query("UPDATE events SET seats_available=$2 WHERE id=$1", [id, seats]);
}
