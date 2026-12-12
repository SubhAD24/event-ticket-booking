import { cancellationScope } from "../verification/cancellationDelivery.ts";
import { consumeCode } from "../verification/codes.ts";
import type { Pool } from "pg";
import { withTransaction } from "../db/withTransaction.ts";
import { lockEvent, bookingWindow, setAvailableSeats } from "../events/events.repo.ts";

export async function listMyBookings(pool: Pool, userId: string) {
  const { rows } = await pool.query(`
    SELECT b.id, e.id AS "eventId", e.name AS "eventName", e.venue, e.starts_at AS "startsAt",
           b.ticket_count AS tickets, b.unit_price_minor AS "unitPriceMinor",
           b.total_price_minor::text AS "totalPriceMinor", b.status, b.booked_at AS "bookedAt",
           b.cancelled_count AS "cancelledTickets", b.ticket_count-b.cancelled_count AS "remainingTickets", right(u.mobile,4) AS "mobileHint", b.cancelled_at AS "cancelledAt", (b.status='confirmed' AND e.starts_at > statement_timestamp()) AS cancellable
    FROM bookings b JOIN users u ON u.id=b.user_id JOIN events e ON e.id=b.event_id
    WHERE b.user_id=$1 ORDER BY b.booked_at DESC, b.id DESC`, [userId]);
  return rows;
}

export function cancelMyBooking(pool: Pool, userId: string, id: string, secret: Uint8Array, proof: {challengeId:string;code:string}|undefined, mode:"sms"|"demo") {
  return withTransaction(pool, async tx => {
    const lookup = await tx.query("SELECT event_id FROM bookings WHERE id=$1 AND user_id=$2", [id, userId]);
    if (!lookup.rowCount) return "BOOKING_NOT_FOUND";
    const eventId = lookup.rows[0].event_id;
    const event = await lockEvent(tx, eventId);
    const locked = await tx.query("SELECT status,ticket_count,cancelled_count FROM bookings WHERE id=$1 AND user_id=$2 FOR UPDATE", [id, userId]);
    const booking = locked.rows[0];
    if (!event || !booking) return "BOOKING_NOT_FOUND";
    if (booking.status === "cancelled") return "ALREADY_CANCELLED";
    const window = await bookingWindow(tx, eventId);
    if (!window.open) return "EVENT_STARTED";
    // Resolve the remaining quantity under both locks so concurrent retries cannot return seats twice.
    const available = booking.ticket_count - booking.cancelled_count;
    let quantity = available;
    if (proof) {
      const verified = await consumeCode(tx,secret,userId,cancellationScope(mode,id),proof.challengeId,proof.code);
      if (!verified) return "INVALID_CODE";
      quantity = verified.quantity;
      if (quantity > available) return "INVALID_QUANTITY";
      if (mode === "sms") {
        const phone = await tx.query("UPDATE users SET mobile=$2 WHERE id=$1 AND (mobile IS NULL OR mobile=$2)",[userId,verified.destination]);
        if (!phone.rowCount) return "PHONE_CHANGED";
      }
    }
    const remaining = available - quantity;
    const status = remaining===0 ? "cancelled" : "confirmed";
    await tx.query(`UPDATE bookings SET cancelled_count=cancelled_count+$2,status=$3,
      cancelled_at=CASE WHEN $3='cancelled' THEN $4::timestamptz ELSE NULL END WHERE id=$1`,[id,quantity,status,window.at]);
    await setAvailableSeats(tx,eventId,event.seats_available+quantity);
    return {id,status,remainingTickets:remaining,cancelledNow:quantity};
  });
}
