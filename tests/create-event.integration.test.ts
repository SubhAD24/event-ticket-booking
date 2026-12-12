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
const catalogueCodes = ["MUSIC", "TALK", "PAST", "HIDDEN"].map(suffix => code + "-" + suffix);
const start = new Date(Date.now() + 2 * 86400000).toISOString();
const later = new Date(Date.now() + 3 * 86400000).toISOString();
const password = "a local test passphrase";
const emails = ["admin", "customer"].map(role => role + run + "@example.test");
const codes=new Map<string,string>();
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
  server = createApp(pool, randomBytes(32), async m=>{codes.set(m.id,m.code);}, true).listen(0, "127.0.0.1");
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
  for (const [i, eventCode] of catalogueCodes.entries()) {
    const isTalk = i === 1;
    await pool.query(`INSERT INTO events(event_code,name,venue,category,starts_at,ticket_price_minor,seats_available,archived_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [eventCode, run + (isTalk ? " Guest Talk" : " Jazz"),
      run + (isTalk ? " Studio" : " Hall"), isTalk ? "conference" : "concert",
      i === 2 ? "2000-01-01T00:00:00Z" : isTalk ? later : start, isTalk ? 300 : 100, isTalk ? 0 : 2, i === 3 ? start : null]);
  }
});
afterAll(async () => {
  try {
    if (server) await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve()));
    await pool.query("DELETE FROM events WHERE event_code = ANY($1::text[])", [[code, code + "-DUP", ...catalogueCodes]]);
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

function getCatalogue(path: string, filters: Record<string, string>, token?: string) {
  return fetch(base + path + "?" + new URLSearchParams(filters), {
    headers: token ? { authorization: "Bearer " + token } : {},
  });
}
test("both catalogue routes require login and show only upcoming unarchived fixtures", async () => {
  for (const path of ["/api/events", "/api/events/search"]) {
    expect((await getCatalogue(path, {})).status).toBe(401);
    const res = await getCatalogue(path, { venue: run }, customer);
    expect(res.status).toBe(200);
    const page = await res.json();
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 20 });
    expect(page.items.map((e: { eventCode: string }) => e.eventCode)).toEqual(catalogueCodes.slice(0, 2));
    expect(page.items[1]).toMatchObject({ soldOut: true, bookable: false });
  }
});
test("all five filters narrow results independently and together", async () => {
  const cases: Record<string, string>[] = [
    { name: run + " JAZZ" }, { venue: run + " HALL" }, { name: run, category: "Concert" },
    { name: run, dateFrom: start, dateTo: later }, { name: run, minPrice: "100", maxPrice: "100" },
    { name: "jazz", venue: run, category: "concert", dateFrom: start, dateTo: later, maxPrice: "100" },
  ];
  for (const filters of cases) {
    const page = await (await getCatalogue("/api/events/search", filters, customer)).json();
    expect(page.total).toBe(1);
    expect(page.items[0].eventCode).toBe(catalogueCodes[0]);
  }
});
test("later and empty pages retain total count", async () => {
  for (const number of [2, 3]) {
    const page = await (await getCatalogue("/api/events", { name: run, page: String(number), pageSize: "1" }, customer)).json();
    expect(page).toMatchObject({ total: 2, page: number, pageSize: 1 });
    expect(page.items.map((e: { eventCode: string }) => e.eventCode)).toEqual(number === 2 ? [catalogueCodes[1]] : []);
  }
});
test("rejects malformed filters and reversed ranges", async () => {
  const cases: Record<string, string>[] = [{ page: "0" }, { pageSize: "101" }, { dateFrom: "today" },
    { dateFrom: later, dateTo: start }, { minPrice: "200", maxPrice: "100" }, { minPrice: "-1" }];
  for (const filters of cases) expect((await getCatalogue("/api/events/search", filters, customer)).status).toBe(400);
});

async function withBookingEvent(startOffsetDays: number, runTest: (id: string) => Promise<void>) {
  const id = randomUUID();
  await pool.query(`INSERT INTO events(id,event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
    VALUES ($1,$2,'Ticket demo','Main Hall','concert',clock_timestamp() + $3 * interval '1 day',25000,3)`,
    [id, id, startOffsetDays]);
  try {
    await runTest(id);
  } finally {
    await pool.query("DELETE FROM bookings WHERE event_id=$1", [id]);
    await pool.query("DELETE FROM events WHERE id=$1", [id]);
  }
}
test("booking requires login and accepts only a positive whole ticket count", async () => {
  await withBookingEvent(1, async id => {
    const path = "/api/events/" + id + "/book";
    expect((await post(path, { tickets: 1 })).status).toBe(401);
    for (const data of [{ tickets: 0 }, { tickets: 1.5 }, { tickets: -1 }, { tickets: "1" }, { tickets: 1, userId: randomUUID() }]) {
      expect((await post(path, data, customer)).status).toBe(400);
    }
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [id])).rows[0].seats_available).toBe(3);
  });
});
test("a purchase records the caller and price, and overbooking leaves inventory unchanged", async () => {
  await withBookingEvent(1, async id => {
    const path = "/api/events/" + id + "/book";
    const success = await post(path, { tickets: 2 }, customer);
    expect(success.status).toBe(201);
    const { booking } = await success.json();
    const refused = await post(path, { tickets: 2 }, customer);
    expect(refused.status).toBe(409);
    expect((await refused.json()).error.code).toBe("INSUFFICIENT_SEATS");
    const { rows } = await pool.query(`SELECT b.id, b.status, b.ticket_count, b.total_price_minor, u.email, e.seats_available
      FROM bookings b JOIN users u ON u.id=b.user_id JOIN events e ON e.id=b.event_id WHERE b.event_id=$1`, [id]);
    expect(rows).toEqual([{ id: booking.id, status: "confirmed", ticket_count: 2, total_price_minor: "50000", email: emails[1], seats_available: 1 }]);
  });
});
test("past events and missing events cannot be booked", async () => {
  await withBookingEvent(-1, async id => {
    const past = await post("/api/events/" + id + "/book", { tickets: 1 }, customer);
    expect(past.status).toBe(409);
    expect((await past.json()).error.code).toBe("EVENT_STARTED");
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [id])).rows[0].seats_available).toBe(3);
  });
  expect((await post("/api/events/" + randomUUID() + "/book", { tickets: 1 }, customer)).status).toBe(404);
});

async function purchaseTwo(eventId: string) {
  const response = await post("/api/events/" + eventId + "/book", { tickets: 2 }, customer);
  expect(response.status).toBe(201);
  return (await response.json()).booking.id as string;
}
async function cancelProof(id:string,quantity=2){
  const response=await post("/api/bookings/"+id+"/cancel-code",{quantity,password,mobile:"+12025550123"},customer);
  expect(response.status).toBe(202);
  const {challengeId,demoCode}=await response.json();
  if (process.env.OTP_MODE==="local") {
    expect(demoCode).toMatch(/^\d{6}$/);
    expect(codes.has(challengeId)).toBe(false);
    return {challengeId,code:demoCode};
  }
  expect(demoCode).toBeUndefined();
  expect(codes.has(challengeId)).toBe(true);
  return {challengeId,code:codes.get(challengeId)};
}
function history(token: string) {
  return fetch(base + "/api/bookings/me", { headers: { authorization: "Bearer " + token } });
}
test("history is private and preserves the purchase price", async () => {
  expect((await fetch(base + "/api/bookings/me")).status).toBe(401);
  await withBookingEvent(1, async id => {
    const bookingId = await purchaseTwo(id);
    await pool.query("UPDATE events SET ticket_price_minor=70000 WHERE id=$1", [id]);
    const mine = await history(customer);
    expect(mine.status).toBe(200);
    expect((await mine.json()).items).toEqual([expect.objectContaining({
      id: bookingId, eventId: id, tickets: 2, unitPriceMinor: 25000, totalPriceMinor: "50000", cancellable: true,
    })]);
    expect((await (await history(admin)).json()).items).toEqual([]);
    const path = "/api/bookings/" + bookingId + "/cancel";
    expect((await post(path, {})).status).toBe(401);
    expect((await post(path, {}, admin)).status).toBe(404);
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [id])).rows[0].seats_available).toBe(1);
  });
});
test("concurrent cancellations restore the purchased seats once and retain history", async () => {
  await withBookingEvent(1, async id => {
    const bookingId = await purchaseTwo(id);
    const proof=await cancelProof(bookingId);
    const cancel = () => post("/api/bookings/" + bookingId + "/cancel", proof, customer);
    const replies = await Promise.all([cancel(), cancel()]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [id])).rows[0].seats_available).toBe(3);
    expect((await (await history(customer)).json()).items[0]).toMatchObject({
      id: bookingId, status: "cancelled", cancellable: false, cancelledAt: expect.any(String),
    });
  });
});
test("started events close cancellation without changing the booking or inventory", async () => {
  await withBookingEvent(1, async id => {
    const bookingId = await purchaseTwo(id);
    await pool.query("UPDATE events SET starts_at=clock_timestamp() WHERE id=$1", [id]);
    const reply = await post("/api/bookings/" + bookingId + "/cancel", {}, customer);
    expect(reply.status).toBe(409);
    expect((await reply.json()).error.code).toBe("EVENT_STARTED");
    expect((await (await history(customer)).json()).items[0]).toMatchObject({ status: "confirmed", cancellable: false });
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [id])).rows[0].seats_available).toBe(1);
  });
});

function manage(id: string, method: string, token: string, data?: object) {
  return fetch(base + "/api/events/" + id, { method, headers: {
    authorization: "Bearer " + token, "content-type": "application/json",
  }, body: data && JSON.stringify(data) });
}
test("admin edits preserve stock and atomic seat additions require admin access", async () => {
  await withBookingEvent(1, async id => {
    expect((await manage(id, "PUT", customer, { name: "Changed" })).status).toBe(403);
    expect((await manage(id, "DELETE", customer)).status).toBe(403);
    expect((await post("/api/events/"+id+"/add-seats", { seats: 2 }, customer)).status).toBe(403);
    expect((await manage(id, "PUT", admin, { eventCode: catalogueCodes[0] })).status).toBe(409);
    expect((await manage(id, "PUT", admin, { name: "Updated title" })).status).toBe(204);
    expect((await post("/api/events/"+id+"/add-seats", { seats: 0 }, admin)).status).toBe(400);
    const add = () => post("/api/events/"+id+"/add-seats", { seats: 4 }, admin);
    expect((await Promise.all([add(),add()])).map(r=>r.status)).toEqual([200,200]);
    expect((await pool.query("SELECT name,seats_available FROM events WHERE id=$1",[id])).rows[0]).toEqual({name:"Updated title",seats_available:11});
  });
});
test("confirmed bookings protect the schedule and archival; cancelled history survives archival", async () => {
  await withBookingEvent(1, async id => {
    const bookingId = await purchaseTwo(id);
    expect((await manage(id, "PUT", admin, { startsAt: later })).status).toBe(409);
    expect((await manage(id, "DELETE", admin)).status).toBe(409);
    expect((await manage(id, "PUT", admin, { ticketPriceMinor: 75000 })).status).toBe(204);
    expect((await post("/api/bookings/"+bookingId+"/cancel",await cancelProof(bookingId),customer)).status).toBe(200);
    expect((await manage(id, "DELETE", admin)).status).toBe(204);
    expect((await post("/api/events/"+id+"/book",{tickets:1},customer)).status).toBe(404);
    expect((await (await history(customer)).json()).items[0]).toMatchObject({id:bookingId,status:"cancelled",totalPriceMinor:"50000"});
  });
});

test("partial cancellation requires a fresh code and restores only the selected ticket",async()=>{
  await withBookingEvent(1,async event=>{
    const id=await purchaseTwo(event),path="/api/bookings/"+id+"/cancel";
    const proof=await cancelProof(id,1);
    expect((await post(path,{...proof,code:proof.code==="000000"?"111111":"000000"},customer)).status).toBe(400);
    expect((await post(path,proof,customer)).status).toBe(200);
    expect((await post(path,proof,customer)).status).toBe(400);
    expect((await (await history(customer)).json()).items[0]).toMatchObject({remainingTickets:1,cancelledTickets:1,cancellable:true});
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1",[event])).rows[0].seats_available).toBe(2);
    const full = await post(path,{},customer);
    expect((await full.json()).booking).toMatchObject({status:"cancelled",cancelledNow:1,remainingTickets:0});
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1",[event])).rows[0].seats_available).toBe(3);
  });
});

test("five wrong codes or an expired code leave inventory and tickets unchanged",async()=>{
  await withBookingEvent(1,async event=>{
    const id=await purchaseTwo(event),path="/api/bookings/"+id+"/cancel";
    const proof=await cancelProof(id,1);
    const wrong={...proof,code:proof.code==="000000"?"111111":"000000"};
    for(let i=0;i<5;i++) expect((await post(path,wrong,customer)).status).toBe(400);
    expect((await post(path,proof,customer)).status).toBe(400);
    await pool.query("UPDATE verification_codes SET issued_at=clock_timestamp()-interval '2 minutes' WHERE id=$1",[proof.challengeId]);
    const newProof=await cancelProof(id,1);
    await pool.query("UPDATE verification_codes SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[newProof.challengeId]);
    expect((await post(path,newProof,customer)).status).toBe(400);
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1",[event])).rows[0].seats_available).toBe(1);
  });
});

test("bare owner POST cancels the entire booking exactly once without a code", async () => {
  await withBookingEvent(1, async eventId => {
    const id = await purchaseTwo(eventId);
    const cancel = () => fetch(base + "/api/bookings/" + id + "/cancel", {
      method: "POST", headers: { authorization: "Bearer " + customer }
    });
    const replies = await Promise.all([cancel(), cancel()]);
    expect(replies.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await replies.find(r => r.ok)!.json()).booking).toMatchObject({
      id, status: "cancelled", cancelledNow: 2, remainingTickets: 0
    });
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1", [eventId])).rows[0].seats_available).toBe(3);
  });
});

test("malformed verification or quantity alone cannot trigger full cancellation", async () => {
  await withBookingEvent(1, async eventId => {
    const id = await purchaseTwo(eventId);
    for (const body of [{quantity: 1}, {code: "123456"}, []]) {
      expect((await post("/api/bookings/" + id + "/cancel", body, customer)).status).toBe(400);
    }
    expect((await (await history(customer)).json()).items[0]).toMatchObject({id, remainingTickets: 2});
  });
});

test("fifty concurrent requests reserve ten seats exactly once each", async () => {
  await withBookingEvent(1, async id => {
    await pool.query("UPDATE events SET seats_available=10 WHERE id=$1", [id]);
    const replies = await Promise.all(Array.from({ length: 50 }, () => post("/api/events/" + id + "/book", {tickets: 1}, customer)));
    expect(replies.filter(r => r.status === 201)).toHaveLength(10);
    expect(replies.filter(r => r.status === 409)).toHaveLength(40);
    const { rows } = await pool.query("SELECT seats_available, (SELECT count(*)::int FROM bookings WHERE event_id=$1) AS booked FROM events WHERE id=$1", [id]);
    expect(rows[0]).toEqual({seats_available:0, booked:10});
  });
});

test("archive and booking serialize on the event", async () => {
  await withBookingEvent(1, async id => {
    const [archive, purchase] = await Promise.all([manage(id,"DELETE",admin),post("/api/events/"+id+"/book",{tickets:1},customer)]);
    expect([[204,404],[409,201]]).toContainEqual([archive.status,purchase.status]);
    const {rows} = await pool.query("SELECT archived_at IS NOT NULL AS archived, seats_available FROM events WHERE id=$1",[id]);
    expect(rows[0]).toEqual({archived:archive.status===204,seats_available:purchase.status===201?2:3});
  });
});

test("a price change from 500 to 700 rupees preserves both purchase snapshots", async () => {
  await withBookingEvent(1, async id => {
    for (const price of [50000,70000]) {
      expect((await manage(id,"PUT",admin,{ticketPriceMinor:price})).status).toBe(204);
      expect((await post("/api/events/"+id+"/book",{tickets:1},customer)).status).toBe(201);
    }
    const {rows} = await pool.query("SELECT unit_price_minor,total_price_minor FROM bookings WHERE event_id=$1 ORDER BY unit_price_minor",[id]);
    expect(rows).toEqual([{unit_price_minor:50000,total_price_minor:"50000"},{unit_price_minor:70000,total_price_minor:"70000"}]);
  });
});

test("unknown routes and invalid booking IDs return traceable JSON",async()=>{
  for(const [path,status] of [["/api/no-such-route",404],["/api/bookings/invalid/cancel",400]] as const){
    const response=await post(path,{},customer);
    expect(response.status).toBe(status);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await response.json()).error).toMatchObject({code:expect.any(String),message:expect.any(String),requestId:expect.any(String)});
  }
});

test("empty filters and IST calendar dates are accepted",async()=>{
  const res=await getCatalogue("/api/events/search",{name:"",page:"",category:" ",dateFrom:"2026-12-15",dateTo:"2026-12-15"},customer);
  expect(res.status).toBe(200);
  expect((await getCatalogue("/api/events/search",{dateFrom:"2026-02-30"},customer)).status).toBe(400);
});

test.each(["55P03","57014"])("maps database cancellation %s to a traceable retryable response",async code=>{
  const {vi}=await import("vitest");
  const query=vi.spyOn(pool,"query").mockRejectedValueOnce(Object.assign(new Error("database cancelled operation"),{code}));
  try {
    const response=await history(customer);
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("1");
    expect((await response.json()).error).toMatchObject({code:"DATABASE_BUSY",requestId:expect.any(String)});
  } finally {query.mockRestore();}
});

test("a pool can serve the next query after an idle-client error notification",async()=>{
  const {createPool}=await import("../apps/api/src/db/pool.ts");
  const isolated=createPool(url!);
  try {
    isolated.emit("error",new Error("simulated idle disconnect"));
    expect((await isolated.query("SELECT 1 AS value")).rows[0].value).toBe(1);
  }finally{await isolated.end();}
});

test("a waiting purchase returns 503 and leaves inventory untouched",async()=>{
  await withBookingEvent(1,async id=>{
    const holder=await pool.connect();
    try{
      await holder.query("BEGIN");
      await holder.query("SELECT id FROM events WHERE id=$1 FOR UPDATE",[id]);
      const response=await post("/api/events/"+id+"/book",{tickets:1},customer);
      expect(response.status).toBe(503);
      expect((await response.json()).error.code).toBe("DATABASE_BUSY");
    }finally{await holder.query("ROLLBACK");holder.release();}
    expect((await pool.query("SELECT seats_available FROM events WHERE id=$1",[id])).rows[0].seats_available).toBe(3);
  });
},10000);

test("catalogue capacity includes occupied seats after a purchase",async()=>{
  await withBookingEvent(1,async id=>{
    await purchaseTwo(id);
    const r=await getCatalogue("/api/events/search",{name:"Ticket demo"},customer);
    expect((await r.json()).items.find(item=>item.id===id)).toMatchObject({capacity:3,seatsAvailable:1});
  });
});

test("recovery throttling leaves the registration quota available",async()=>{
  let limited=false;
  for(let i=0;i<11;i++){
    const response=await post("/api/auth/forgot-password",{email:"absent@example.test"});
    if(response.status===429){
      expect((await response.json()).error).toMatchObject({code:"RATE_LIMITED",requestId:expect.any(String)});
      limited=true;break;
    }
    expect(response.status).toBe(202);
  }
  expect(limited).toBe(true);
  expect((await post("/api/auth/register",{})).status).toBe(400);
});
