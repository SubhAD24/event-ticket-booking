import express from "express";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { requireUser } from "../identity/authorize.ts";
import { withTransaction } from "../db/withTransaction.ts";
import { createEventBody } from "./event.schema.ts";

const edits = createEventBody.omit({ seatsAvailable: true }).partial().refine(v => Object.keys(v).length > 0);
const addition = z.strictObject({ seats: z.number().int().positive().max(2147483647) });

async function confirmedSeats(tx: PoolClient, id: string) {
  const result = await tx.query("SELECT coalesce(sum(ticket_count-cancelled_count),0) AS n FROM bookings WHERE event_id=$1 AND status='confirmed'", [id]);
  return Number(result.rows[0].n);
}

export function manageRoutes(pool: Pool, secret: Uint8Array) {
  const router = express.Router();
  const admin = requireUser(pool, secret, "admin");
  const parse = express.json({ limit: "8kb" });
  const codes = {
    INVALID_INPUT: [400, "Check the event details and date."],
    NOT_FOUND: [404, "Event not found."],
    EVENT_HAS_ACTIVE_BOOKINGS: [409, "Confirmed tickets prevent archiving or rescheduling this event."],
    EVENT_CODE_IN_USE: [409, "Choose a unique event code."],
    CAPACITY_LIMIT: [409, "The total seat capacity is too large."],
  } as const;
  type Outcome = keyof typeof codes | "DONE" | { seatsAvailable: number };
  function change(operation: "edit" | "archive" | "add"): express.RequestHandler {
    return async (req,res) => {
      const id = z.uuid().safeParse(req.params.id);
      const edit = operation === "edit" ? edits.safeParse(req.body) : undefined;
      const add = operation === "add" ? addition.safeParse(req.body) : undefined;
      let outcome: Outcome = "INVALID_INPUT";
      if (id.success && edit?.success !== false && add?.success !== false) {
        try {
          outcome = await withTransaction<Outcome>(pool, async tx => {
            const { rows } = await tx.query("SELECT seats_available FROM events WHERE id=$1 AND archived_at IS NULL FOR UPDATE", [id.data]);
            if (!rows.length) return "NOT_FOUND";
            if (add?.success) {
              const seats = rows[0].seats_available + add.data.seats;
              if (seats + await confirmedSeats(tx,id.data) > 2147483647) return "CAPACITY_LIMIT";
              await tx.query("UPDATE events SET seats_available=$2 WHERE id=$1", [id.data,seats]);
              return { seatsAvailable: seats };
            }
            const fields = edit?.data;
            const timing = await tx.query(`SELECT starts_at > clock_timestamp() AS upcoming,
              $2::timestamptz IS DISTINCT FROM starts_at AS changed, $2::timestamptz > clock_timestamp() AS valid
              FROM events WHERE id=$1`, [id.data,fields?.startsAt]);
            const { upcoming, changed, valid } = timing.rows[0];
            const rescheduling = Boolean(fields?.startsAt && changed);
            if (rescheduling && (!upcoming || !valid)) return "INVALID_INPUT";
            if ((rescheduling || (operation === "archive" && upcoming)) && await confirmedSeats(tx,id.data) > 0) return "EVENT_HAS_ACTIVE_BOOKINGS";
            if (!fields) await tx.query("UPDATE events SET archived_at=clock_timestamp() WHERE id=$1", [id.data]);
            else await tx.query(`UPDATE events SET name=coalesce($2,name),venue=coalesce($3,venue),
              category=coalesce($4,category),event_code=coalesce($5,event_code),
              starts_at=coalesce($6,starts_at),ticket_price_minor=coalesce($7,ticket_price_minor) WHERE id=$1`,
              [id.data,fields.name,fields.venue,fields.category,fields.eventCode,fields.startsAt,fields.ticketPriceMinor]);
            return "DONE";
          });
        } catch(error) {
          const e = error as {code?:string;constraint?:string};
          if (e.code !== "23505" || e.constraint !== "events_event_code_key") throw error;
          outcome = "EVENT_CODE_IN_USE";
        }
      }
      if (outcome === "DONE") {res.sendStatus(204); return;}
      if (typeof outcome === "object") {res.json(outcome); return;}
      const [status,message] = codes[outcome];
      res.status(status).json({error:{code:outcome,message,requestId:res.locals.requestId}});
    };
  }
  router.put("/:id", admin, parse, change("edit"));
  router.delete("/:id", admin, change("archive"));
  router.post("/:id/add-seats", admin, parse, change("add"));
  return router;
}
