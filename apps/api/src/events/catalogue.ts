import type { Pool } from "pg";
import { z } from "zod";

const textFilter = z.string().trim().min(1).max(200).optional();
const instant = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => !/\.\d{4}/.test(value),
    "Use at most millisecond precision.",
  )
  .optional();
function integer(min: number, max: number) {
  return z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
}

const dayBoundary = (through: boolean) =>
  z.union([
    z.iso
      .date()
      .transform((day) =>
        new Date(
          Date.parse(day + "T00:00:00+05:30") + (through ? 86400000 : 0),
        ).toISOString(),
      ),
    instant,
  ]);
const queryFields = z
  .strictObject({
    name: textFilter,
    venue: textFilter,
    category: textFilter,
    dateFrom: dayBoundary(false),
    dateTo: dayBoundary(true),
    minPrice: integer(0, 2147483647).optional(),
    maxPrice: integer(0, 2147483647).optional(),
    page: integer(1, 2147483647).default(1),
    pageSize: integer(1, 100).default(20),
  })
  .refine(
    (q) =>
      !q.dateFrom || !q.dateTo || Date.parse(q.dateFrom) < Date.parse(q.dateTo),
    { message: "dateFrom must precede dateTo", path: ["dateTo"] },
  )
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    { message: "maxPrice must be at least minPrice", path: ["maxPrice"] },
  );

export const catalogueQuery = z.preprocess((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  return Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) =>
        !(
          key in queryFields.shape &&
          typeof value === "string" &&
          !value.trim()
        ),
    ),
  );
}, queryFields);

export async function listUpcomingEvents(
  pool: Pool,
  q: z.infer<typeof catalogueQuery>,
) {
  // Both the count and the page see the same database snapshot and time boundary.
  const { rows } = await pool.query(
    `
    WITH matches AS (
      SELECT id, event_code AS "eventCode", name, venue, category, starts_at AS "startsAt",
             ticket_price_minor AS "ticketPriceMinor", seats_available AS "seatsAvailable",
             seats_available = 0 AS "soldOut", seats_available > 0 AS bookable
      FROM events
      WHERE archived_at IS NULL AND starts_at > statement_timestamp()
        AND ($1::text IS NULL OR strpos(lower(name), lower($1)) > 0)
        AND ($2::text IS NULL OR strpos(lower(venue), lower($2)) > 0)
        AND ($3::text IS NULL OR lower(category) = lower($3))
        AND ($4::timestamptz IS NULL OR starts_at >= $4)
        AND ($5::timestamptz IS NULL OR starts_at < $5)
        AND ($6::integer IS NULL OR ticket_price_minor >= $6)
        AND ($7::integer IS NULL OR ticket_price_minor <= $7)
    ), page_rows AS (
      SELECT m.*, m."seatsAvailable" + coalesce((SELECT sum(b.ticket_count-b.cancelled_count) FROM bookings b WHERE b.event_id=m.id AND b.status='confirmed'),0) AS capacity FROM (SELECT * FROM matches ORDER BY "startsAt", id LIMIT $8 OFFSET $9) m
    )
    SELECT statement_timestamp() AS "serverTime",
           (SELECT count(*) FROM matches) AS total,
           (SELECT coalesce(json_agg(p ORDER BY p."startsAt", p.id), '[]'::json) FROM page_rows p) AS items
  `,
    [
      q.name,
      q.venue,
      q.category,
      q.dateFrom,
      q.dateTo,
      q.minPrice,
      q.maxPrice,
      q.pageSize,
      (q.page - 1) * q.pageSize,
    ],
  );
  const { serverTime, total, items } = rows[0];
  return {
    serverTime,
    total: Number(total),
    items,
    page: q.page,
    pageSize: q.pageSize,
  };
}
