import { afterAll, beforeAll, expect, test } from "vitest";
import pg from "pg";
import { jwtVerify } from "jose";
import { randomBytes, randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createApp } from "../apps/api/src/app.ts";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/tickets_test") {
  throw new Error("Set TEST_DATABASE_URL to the dedicated tickets_test database");
}
const pool = new pg.Pool({ connectionString: url });
const email = randomUUID() + "@example.test";
const jwtSecret = randomBytes(32);
const loginEmail = randomUUID() + "@example.test";
const password = "a long test passphrase";
const resetEmail=randomUUID()+"@example.test";
let resetCode="";
let server: Server;
let endpoint: string;
beforeAll(async () => {
  server = createApp(pool, jwtSecret, async m=>{resetCode=m.code;}).listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  endpoint = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/auth/register";
});
afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    await pool.query("DELETE FROM users WHERE email = ANY($1::text[])", [[email, loginEmail, resetEmail]]);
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

test("a registered customer receives a one-hour signed token; failed logins share one response", async () => {
  const signup = await register({ email: loginEmail, password });
  expect(signup.status).toBe(201);
  const { user } = await signup.json();
  const login = (email: string, password: string) => fetch(endpoint.replace(/register$/, "login"), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  const success = await login(loginEmail.toUpperCase(), password);
  expect(success.status).toBe(200);
  expect(success.headers.get("cache-control")).toBe("no-store");
  const body = await success.json();
  const { payload } = await jwtVerify(body.accessToken, jwtSecret, {
    algorithms: ["HS256"], issuer: "ticket-api", audience: "ticket-web",
  });
  expect(payload.sub).toBe(user.id);
  expect(payload.role).toBe("customer");
  expect(payload.exp! - payload.iat!).toBe(3600);
  for (const address of [loginEmail, randomUUID() + "@example.test"]) {
    const failure = await login(address, "an incorrect passphrase");
    expect(failure.status).toBe(401);
    expect(await failure.json()).toEqual({
      error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password.", requestId: expect.any(String) },
    });
  }
});

test("email recovery replaces the password, invalidates the session and consumes the code",async()=>{
  const auth=(route:string,body:object)=>fetch(endpoint.replace("/register","/"+route),{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const body={email:resetEmail,password};
  expect((await register(body)).status).toBe(201);
  const token=(await (await auth("login",body)).json()).accessToken;
  expect((await auth("forgot-password",{email:resetEmail})).status).toBe(202);
  const reset={email:resetEmail,code:resetCode,password:"a new unique passphrase"};
  expect((await auth("reset-password",reset)).status).toBe(204);
  expect((await auth("reset-password",reset)).status).toBe(400);
  expect((await auth("login",body)).status).toBe(401);
  expect((await auth("login",{...body,password:reset.password})).status).toBe(200);
  expect((await fetch(endpoint.replace("auth/register","bookings/me"),{headers:{authorization:"Bearer "+token}})).status).toBe(401);
});
