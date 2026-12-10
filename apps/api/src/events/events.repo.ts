import type { NewEvent } from "./event.schema.ts";
import type { Pool, PoolClient } from "pg";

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

export async function createEvent(pool: Pool, input: NewEvent) {
  const { rows } = await pool.query(`
    INSERT INTO events(event_code, name, venue, category, starts_at, ticket_price_minor, seats_available)
    SELECT $1, $2, $3, $4, $5::timestamptz, $6, $7 WHERE $5::timestamptz > clock_timestamp()
    RETURNING id, event_code AS "eventCode", name, venue, category, starts_at AS "startsAt",
              ticket_price_minor AS "ticketPriceMinor", seats_available AS "seatsAvailable",
              seats_available = 0 AS "soldOut", seats_available > 0 AND starts_at > clock_timestamp() AS bookable
  `, [input.eventCode, input.name, input.venue, input.category, input.startsAt, input.ticketPriceMinor, input.seatsAvailable]);
  return rows[0];
}
