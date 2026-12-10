import express from "express";
import type { Pool } from "pg";
import { requireAdmin } from "../identity/authorize.ts";
import { createEventBody } from "./event.schema.ts";
import { createEvent } from "./events.repo.ts";

export function eventRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  router.post("/", requireAdmin(pool, secret), express.json({ limit: "8kb" }), async (req, res) => {
    const requestId = res.locals.requestId;
    const parsed = createEventBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Check the event details.", fields: parsed.error.flatten().fieldErrors, requestId } });
      return;
    }
    try {
      const event = await createEvent(pool, parsed.data);
      if (!event) {
        res.status(400).json({ error: { code: "INVALID_START_TIME", message: "Choose a future start time.", requestId } });
        return;
      }
      res.status(201).json({ event });
    } catch (error) {
      const failure = error as { code?: string; constraint?: string };
      if (failure.code !== "23505" || failure.constraint !== "events_event_code_key") throw error;
      res.status(409).json({ error: { code: "EVENT_CODE_IN_USE", message: "Choose a unique event code.", requestId } });
    }
  });
  return router;
}
