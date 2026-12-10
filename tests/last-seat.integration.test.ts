import pg from "pg";
import { afterAll, expect, test } from "vitest";
import { randomUUID } from "node:crypto";
import { bookTickets } from "../apps/api/src/bookings/bookTickets.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/tickets_test") {
  throw new Error("Set TEST_DATABASE_URL to the dedicated tickets_test database");
}
const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 10000 });
afterAll(() => pool.end());

test("two customers racing for the final seat produce exactly one confirmed booking", async () => {
  const eventId = randomUUID();
  const userIds = [randomUUID(), randomUUID()];
  try {
    for (const id of userIds) {
      await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,'test-fixture')", [id, id + "@example.test"]);
    }
    await pool.query(`INSERT INTO events(id,event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
      VALUES ($1,$2,'Race test','Hall','concert',clock_timestamp()+interval '1 day',50000,1)`, [eventId, eventId]);
    const results = await Promise.allSettled(userIds.map(id => bookTickets(pool, id, eventId, 1)));
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find(result => result.status === "rejected")).toMatchObject({
      reason: { message: "INSUFFICIENT_SEATS" }
    });
    const event = await pool.query("SELECT seats_available FROM events WHERE id=$1", [eventId]);
    expect(event.rows[0].seats_available).toBe(0);
    const bookings = await pool.query("SELECT user_id,status,total_price_minor FROM bookings WHERE event_id=$1", [eventId]);
    expect(bookings.rows).toHaveLength(1);
    expect(userIds).toContain(bookings.rows[0].user_id);
    expect(bookings.rows[0]).toMatchObject({ status: "confirmed", total_price_minor: "50000" });
  } finally {
    await pool.query("DELETE FROM bookings WHERE event_id=$1", [eventId]);
    await pool.query("DELETE FROM events WHERE id=$1", [eventId]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [userIds]);
  }
});
