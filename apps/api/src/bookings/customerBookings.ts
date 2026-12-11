import type { Pool } from "pg";
import { withTransaction } from "../db/withTransaction.ts";
import { lockEvent, bookingWindow, setAvailableSeats } from "../events/events.repo.ts";

export async function listMyBookings(pool: Pool, userId: string) {
  const { rows } = await pool.query(`
    SELECT b.id, e.id AS "eventId", e.name AS "eventName", e.venue, e.starts_at AS "startsAt",
           b.ticket_count AS tickets, b.unit_price_minor AS "unitPriceMinor",
           b.total_price_minor::text AS "totalPriceMinor", b.status, b.booked_at AS "bookedAt",
           b.cancelled_at AS "cancelledAt", (b.status='confirmed' AND e.starts_at > statement_timestamp()) AS cancellable
    FROM bookings b JOIN events e ON e.id=b.event_id
    WHERE b.user_id=$1 ORDER BY b.booked_at DESC, b.id DESC`, [userId]);
  return rows;
}

export function cancelMyBooking(pool: Pool, userId: string, id: string) {
  return withTransaction(pool, async tx => {
    const lookup = await tx.query("SELECT event_id FROM bookings WHERE id=$1 AND user_id=$2", [id, userId]);
    if (!lookup.rowCount) return "BOOKING_NOT_FOUND";
    const eventId = lookup.rows[0].event_id;
    const event = await lockEvent(tx, eventId);
    const locked = await tx.query("SELECT status,ticket_count FROM bookings WHERE id=$1 AND user_id=$2 FOR UPDATE", [id, userId]);
    const booking = locked.rows[0];
    if (!event || !booking) return "BOOKING_NOT_FOUND";
    if (booking.status === "cancelled") return "ALREADY_CANCELLED";
    const window = await bookingWindow(tx, eventId);
    if (!window.open) return "EVENT_STARTED";
    await tx.query("UPDATE bookings SET status='cancelled', cancelled_at=$2 WHERE id=$1", [id, window.at]);
    await setAvailableSeats(tx, eventId, event.seats_available + booking.ticket_count);
    return "CANCELLED";
  });
}
