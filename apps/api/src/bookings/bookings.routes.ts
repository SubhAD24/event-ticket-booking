import express from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { requireUser } from "../identity/authorize.ts";
import { cancelMyBooking, listMyBookings } from "./customerBookings.ts";

export function bookingsRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  router.use(requireUser(pool, secret));
  router.get("/me", async (_req, res) => {
    res.set("Cache-Control", "no-store").json({ items: await listMyBookings(pool, res.locals.userId) });
  });
  router.post("/:id/cancel", async (req, res) => {
    const requestId = res.locals.requestId;
    const id = z.uuid().safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Supply a valid booking ID.", requestId } });
      return;
    }
    const outcome = await cancelMyBooking(pool, res.locals.userId, id.data);
    if (outcome === "CANCELLED") {
      res.json({ booking: { id: id.data, status: "cancelled" } });
      return;
    }
    const errors = {
      BOOKING_NOT_FOUND: [404, "Booking not found."],
      ALREADY_CANCELLED: [409, "This booking has already been cancelled."],
      EVENT_STARTED: [409, "This event has started. Cancellation is closed."],
    } as const;
    const [status, message] = errors[outcome];
    res.status(status).json({ error: { code: outcome, message, requestId } });
  });
  return router;
}
