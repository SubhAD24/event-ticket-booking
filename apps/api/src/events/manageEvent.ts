import type { Pool, PoolClient } from "pg";
import type { NewEvent } from "./event.schema.ts";
import { withTransaction } from "../db/withTransaction.ts";
export type Outcome =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "EVENT_HAS_ACTIVE_BOOKINGS"
  | "EVENT_CODE_IN_USE"
  | "CAPACITY_LIMIT"
  | "DONE"
  | { seatsAvailable: number };
async function confirmedSeats(tx: PoolClient, id: string) {
  const result = await tx.query(
    "SELECT coalesce(sum(ticket_count-cancelled_count),0) AS n FROM bookings WHERE event_id=$1 AND status='confirmed'",
    [id],
  );
  return Number(result.rows[0].n);
}

export async function manageEvent(
  pool: Pool,
  id: string,
  operation: "add" | "edit" | "archive",
  fields?: Partial<Omit<NewEvent, "seatsAvailable">>,
  seatsToAdd?: number,
): Promise<Outcome> {
  return await withTransaction<Outcome>(pool, async (tx) => {
    const { rows } = await tx.query(
      "SELECT seats_available FROM events WHERE id=$1 AND archived_at IS NULL FOR UPDATE",
      [id],
    );
    if (!rows.length) return "NOT_FOUND";
    if (seatsToAdd !== undefined) {
      const seats = rows[0].seats_available + seatsToAdd;
      if (seats + (await confirmedSeats(tx, id)) > 2147483647)
        return "CAPACITY_LIMIT";
      await tx.query("UPDATE events SET seats_available=$2 WHERE id=$1", [
        id,
        seats,
      ]);
      return { seatsAvailable: seats };
    }

    const timing = await tx.query(
      `SELECT starts_at > clock_timestamp() AS upcoming,
              $2::timestamptz IS DISTINCT FROM starts_at AS changed, $2::timestamptz > clock_timestamp() AS valid
              FROM events WHERE id=$1`,
      [id, fields?.startsAt],
    );
    const { upcoming, changed, valid } = timing.rows[0];
    const rescheduling = Boolean(fields?.startsAt && changed);
    if (rescheduling && (!upcoming || !valid)) return "INVALID_INPUT";
    if (
      (rescheduling || (operation === "archive" && upcoming)) &&
      (await confirmedSeats(tx, id)) > 0
    )
      return "EVENT_HAS_ACTIVE_BOOKINGS";
    if (!fields)
      await tx.query(
        "UPDATE events SET archived_at=clock_timestamp() WHERE id=$1",
        [id],
      );
    else
      await tx.query(
        `UPDATE events SET name=coalesce($2,name),venue=coalesce($3,venue),
              category=coalesce($4,category),event_code=coalesce($5,event_code),
              starts_at=coalesce($6,starts_at),ticket_price_minor=coalesce($7,ticket_price_minor) WHERE id=$1`,
        [
          id,
          fields.name,
          fields.venue,
          fields.category,
          fields.eventCode,
          fields.startsAt,
          fields.ticketPriceMinor,
        ],
      );
    return "DONE";
  });
}
