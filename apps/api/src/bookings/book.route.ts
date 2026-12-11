import type { RequestHandler } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { bookTickets } from "./bookTickets.ts";

const bookingBody = z.strictObject({ tickets: z.number().int().min(1).max(2147483647) });
const eventIdSchema = z.uuid();
const bookingErrors = new Map<string, [number, string]>([
  ["INSUFFICIENT_SEATS", [409, "There are too few seats left for this booking."]],
  ["EVENT_STARTED", [409, "Booking closed when the event started."]],
  ["EVENT_NOT_FOUND", [404, "Event not found."]],
]);

export function bookEvent(pool: Pool): RequestHandler {
  return async (req, res) => {
    const requestId = res.locals.requestId;
    const eventId = eventIdSchema.safeParse(req.params.id);
    const input = bookingBody.safeParse(req.body);
    if (!eventId.success || !input.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Supply a valid event ID and a positive whole ticket count.", requestId } });
      return;
    }
    try {
      const id = await bookTickets(pool, res.locals.userId, eventId.data, input.data.tickets);
      res.status(201).json({ booking: { id, eventId: eventId.data, tickets: input.data.tickets, status: "confirmed" } });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const failure = bookingErrors.get(error.message);
      if (!failure) throw error;
      const [status, message] = failure;
      res.status(status).json({ error: { code: error.message, message, requestId } });
    }
  };
}
