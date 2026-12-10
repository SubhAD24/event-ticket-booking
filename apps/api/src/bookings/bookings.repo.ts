import type { PoolClient } from "pg";

export async function insertBooking(tx: PoolClient, userId: string, eventId: string, tickets: number, price: number, at: string) {
  const result = await tx.query(`INSERT INTO bookings
    (user_id,event_id,ticket_count,unit_price_minor,total_price_minor,booked_at)
    VALUES ($1,$2,$3::integer,$4::integer,$3::integer::bigint * $4::integer,$5)
    RETURNING id`, [userId, eventId, tickets, price, at]);
  return result.rows[0].id as string;
}
