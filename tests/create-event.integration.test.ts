import { afterAll, beforeAll, expect, test } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createApp } from "../apps/api/src/app.ts";
import { hashPassword } from "../apps/api/src/identity/password.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/tickets_test") throw new Error("Use the tickets_test database");
const pool = new pg.Pool({ connectionString: url });
const run = randomUUID();
const code = "LIVE-" + run.toUpperCase();
const body = {
  eventCode: code, name: "College Fest", venue: "Main Hall", category: "concert",
  startsAt: new Date(Date.now() + 86400000).toISOString(), ticketPriceMinor: 25000, seatsAvailable: 20,
};
const password = "a local test passphrase";
const emails = ["admin", "customer"].map(role => role + run + "@example.test");
let server: Server;
let base: string;
let admin: string;
let customer: string;

function post(path: string, data: object, token?: string) {
  return fetch(base + path, {
    method: "POST", headers: { "content-type": "application/json", ...(token && { authorization: "Bearer " + token }) },
    body: JSON.stringify(data),
  });
}
beforeAll(async () => {
  server = createApp(pool, randomBytes(32)).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const hash = await hashPassword(password);
  const tokens = [];
  for (const [i, role] of ["admin", "customer"].entries()) {
    await pool.query("INSERT INTO users(email,password_hash,role) VALUES ($1,$2,$3)", [emails[i], hash, role]);
    const login = await post("/api/auth/login", { email: emails[i], password });
    expect(login.status).toBe(200);
    tokens.push((await login.json()).accessToken);
  }
  [admin, customer] = tokens;
});
afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    await pool.query("DELETE FROM events WHERE event_code = ANY($1::text[])", [[code, code + "-DUP"]]);
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [emails]);
  } finally { await pool.end(); }
});
test("requires a valid access token", async () => {
  for (const token of [undefined, "invalid"]) expect((await post("/api/events", body, token)).status).toBe(401);
});
test("customers cannot create events", async () => {
  expect((await post("/api/events", body, customer)).status).toBe(403);
});
test("admins create a persisted event with a normalised code", async () => {
  const response = await post("/api/events", { ...body, eventCode: " " + code.toLowerCase() + " " }, admin);
  expect(response.status).toBe(201);
  const { event } = await response.json();
  expect(event).toMatchObject({ ...body, id: expect.any(String), soldOut: false, bookable: true });
  const { rows } = await pool.query("SELECT event_code, seats_available FROM events WHERE id=$1", [event.id]);
  expect(rows).toEqual([{ event_code: code, seats_available: 20 }]);
});
test("a duplicate code returns 409 and preserves the original event", async () => {
  const eventCode = code + "-DUP";
  expect((await post("/api/events", { ...body, eventCode }, admin)).status).toBe(201);
  const duplicate = await post("/api/events", { ...body, eventCode: eventCode.toLowerCase(), name: "Changed" }, admin);
  expect(duplicate.status).toBe(409);
  expect((await duplicate.json()).error.code).toBe("EVENT_CODE_IN_USE");
  expect((await pool.query("SELECT name FROM events WHERE event_code=$1", [eventCode])).rows).toEqual([{ name: body.name }]);
});
test("invalid inventory and past start times are rejected", async () => {
  for (const fields of [{ seatsAvailable: -1 }, { startsAt: "2000-01-01T00:00:00.000Z" }]) {
    expect((await post("/api/events", { ...body, ...fields }, admin)).status).toBe(400);
  }
});
