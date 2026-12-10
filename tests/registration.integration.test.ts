import { afterAll, beforeAll, expect, test } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/tickets_test") {
  throw new Error("Set TEST_DATABASE_URL to the dedicated tickets_test database");
}
const pool = new pg.Pool({ connectionString: url });
const email = randomUUID() + "@example.test";
const password = "a long test passphrase";
let server: Server;
let endpoint: string;
beforeAll(async () => {
  server = createApp(pool).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  endpoint = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/auth/register";
});
afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    await pool.query("DELETE FROM users WHERE email = $1", [email]);
  } finally {
    await pool.end();
  }
});
function register(body: object) {
  return fetch(endpoint, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
test("normalised duplicate registrations create exactly one customer and return only public fields", async () => {
  const replies = await Promise.all([
    register({ email, password }),
    register({ email: " " + email.toUpperCase() + " ", password }),
  ]);
  expect(replies.map(r => r.status).sort()).toEqual([201, 409]);
  const result = await replies.find(r => r.status === 201)!.json();
  const db = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
  expect(db.rows).toHaveLength(1);
  expect(result).toEqual({ user: { id: db.rows[0].id, email, role: "customer" } });
  expect(db.rows[0].role).toBe("customer");
  expect(db.rows[0].password_hash).toMatch(/^\$argon2id\$/);
  expect(db.rows[0].password_hash).not.toContain(password);
});
test.each([
  { email: "bad", password },
  { email, password: "short" },
  { email, password, role: "admin" },
])("rejects invalid input or supplied role", async body => {
  expect((await register(body)).status).toBe(400);
});
