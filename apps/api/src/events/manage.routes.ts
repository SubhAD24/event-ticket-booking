import express from "express";
import type { Pool } from "pg";
import { z } from "zod";
import { requireUser } from "../identity/authorize.ts";
import { manageEvent, type Outcome } from "./manageEvent.ts";
import { createEventBody } from "./event.schema.ts";

const edits = createEventBody
  .omit({ seatsAvailable: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0);
const addition = z.strictObject({
  seats: z.number().int().positive().max(2147483647),
});

export function manageRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  const admin = requireUser(pool, secret, "admin");
  const parse = express.json({ limit: "8kb" });
  const codes = {
    INVALID_INPUT: [400, "Check the event details and date."],
    NOT_FOUND: [404, "Event not found."],
    EVENT_HAS_ACTIVE_BOOKINGS: [
      409,
      "Confirmed tickets prevent archiving or rescheduling this event.",
    ],
    EVENT_CODE_IN_USE: [409, "Choose a unique event code."],
    CAPACITY_LIMIT: [409, "The total seat capacity is too large."],
  } as const;

  function change(
    operation: "edit" | "archive" | "add",
  ): express.RequestHandler {
    return async (req, res) => {
      const id = z.uuid().safeParse(req.params.id);
      const edit = operation === "edit" ? edits.safeParse(req.body) : undefined;
      const add =
        operation === "add" ? addition.safeParse(req.body) : undefined;
      let outcome: Outcome = "INVALID_INPUT";
      if (id.success && edit?.success !== false && add?.success !== false) {
        try {
          outcome = await manageEvent(
            pool,
            id.data,
            operation,
            edit?.data,
            add?.data.seats,
          );
        } catch (error) {
          const e = error as { code?: string; constraint?: string };
          if (e.code !== "23505" || e.constraint !== "events_event_code_key")
            throw error;
          outcome = "EVENT_CODE_IN_USE";
        }
      }
      if (outcome === "DONE") {
        res.sendStatus(204);
        return;
      }
      if (typeof outcome === "object") {
        res.json(outcome);
        return;
      }
      const [status, message] = codes[outcome];
      res
        .status(status)
        .json({
          error: { code: outcome, message, requestId: res.locals.requestId },
        });
    };
  }
  router.put("/:id", admin, parse, change("edit"));
  router.delete("/:id", admin, change("archive"));
  router.post("/:id/add-seats", admin, parse, change("add"));
  return router;
}
