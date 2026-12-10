import type { Pool } from "pg";
import { withTransaction } from "../db/withTransaction.ts";
import { bookingWindow, lockEvent, setAvailableSeats } from "../events/events.repo.ts";
import { insertBooking } from "./bookings.repo.ts";
import { remainingSeats } from "./booking.rules.ts";

export function bookTickets(pool: Pool, userId: string, eventId: string, tickets: number) {
  return withTransaction(pool, async tx => {
    const event = await lockEvent(tx, eventId);
    if (!event || event.archived_at) throw new Error("EVENT_NOT_FOUND");
    const window = await bookingWindow(tx, eventId);
    if (!window.open) throw new Error("EVENT_STARTED");
    const seats = remainingSeats(event.seats_available, tickets);
    await setAvailableSeats(tx, eventId, seats);
    return insertBooking(tx, userId, eventId, tickets, event.ticket_price_minor, window.at);
  });
}
