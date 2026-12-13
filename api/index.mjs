// apps/api/src/db/pool.ts
import pg from "pg";
function createPool(connectionString) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 1e4
  });
  pool.on(
    "error",
    (error) => console.error("Idle PostgreSQL connection closed", error.message)
  );
  return pool;
}

// apps/api/src/http.ts
import { rateLimit } from "express-rate-limit";
function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message, requestId: res.locals.requestId } });
}
function limitRequests(limit, windowMs = 6e4) {
  return rateLimit({
    limit,
    windowMs,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => fail(res, 429, "RATE_LIMITED", "Too many requests. Try again later.")
  });
}

// apps/api/src/identity/staffRegistration.ts
import express from "express";
import { randomBytes as randomBytes2 } from "node:crypto";

// apps/api/src/identity/authorize.ts
import { errors, jwtVerify } from "jose";
var tokenIssuer = "ticket-api";
var tokenAudience = "ticket-web";
function requireUser(pool, secret, requiredRole) {
  return async (req, res, next) => {
    const requestId = res.locals.requestId;
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "")?.[1];
    const unauthorized = () => res.set("WWW-Authenticate", "Bearer").status(401).json({
      error: { code: "UNAUTHORIZED", message: "Sign in with a valid access token.", requestId }
    });
    if (!token) {
      unauthorized();
      return;
    }
    let userId;
    let version;
    try {
      const { payload } = await jwtVerify(token, secret, {
        algorithms: ["HS256"],
        issuer: tokenIssuer,
        audience: tokenAudience,
        requiredClaims: ["sub", "exp", "iat"],
        typ: "JWT"
      });
      if (typeof payload.sub !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.sub)) {
        unauthorized();
        return;
      }
      userId = payload.sub;
      version = payload.ver ?? 0;
    } catch (error) {
      if (!(error instanceof errors.JOSEError)) throw error;
      unauthorized();
      return;
    }
    const { rows } = await pool.query("SELECT role,session_version FROM users WHERE id=$1", [userId]);
    if (!rows.length || version !== rows[0].session_version) {
      unauthorized();
      return;
    }
    if (requiredRole && rows[0].role !== requiredRole) {
      res.status(403).json({ error: { code: "ADMIN_REQUIRED", message: "An admin account is required.", requestId } });
      return;
    }
    res.locals.userId = userId;
    next();
  };
}

// apps/api/src/identity/staff.repo.ts
import { createHash } from "node:crypto";

// apps/api/src/identity/password.ts
import { argon2, randomBytes, timingSafeEqual } from "node:crypto";
var prefix = "$argon2id$v=19$m=19456,t=2,p=1$";
var encode = (bytes) => bytes.toString("base64").replace(/=+$/, "");
function derive(password, salt) {
  return new Promise((resolve, reject) => {
    argon2("argon2id", {
      message: password,
      nonce: salt,
      memory: 19456,
      passes: 2,
      parallelism: 1,
      tagLength: 32
    }, (error, key) => error ? reject(error) : resolve(key));
  });
}
async function hashPassword(password) {
  const salt = randomBytes(16);
  return prefix + encode(salt) + "$" + encode(await derive(password, salt));
}
var dummyHash = prefix + encode(Buffer.alloc(16)) + "$" + encode(Buffer.alloc(32));
async function verifyPassword(password, stored = dummyHash) {
  if (!stored.startsWith(prefix)) return false;
  const parts = stored.slice(prefix.length).split("$");
  if (parts.length !== 2) return false;
  const salt = Buffer.from(parts[0], "base64");
  const expected = Buffer.from(parts[1], "base64");
  if (salt.length !== 16 || expected.length !== 32) return false;
  return timingSafeEqual(expected, await derive(password, salt));
}

// apps/api/src/db/withTransaction.ts
async function withTransaction(pool, run) {
  const tx = await pool.connect();
  let discard = false;
  try {
    await tx.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await tx.query("SET LOCAL lock_timeout = '3s'");
    await tx.query("SET LOCAL statement_timeout = '5s'");
    const value = await run(tx);
    await tx.query("COMMIT");
    return value;
  } catch (error) {
    try {
      await tx.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    tx.release(discard);
  }
}

// apps/api/src/identity/staff.repo.ts
var digest = (value) => createHash("sha256").update(value).digest();
function issueInvitation(pool, email, invitation, issuer) {
  return pool.query(
    `INSERT INTO staff_invitations(email,digest,issuer,expires_at)
      SELECT $1,$2,$3,clock_timestamp()+interval '24 hours' WHERE NOT EXISTS (SELECT 1 FROM users WHERE email=$1)
      ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,issuer=excluded.issuer,expires_at=excluded.expires_at
      RETURNING expires_at AS "expiresAt"`,
    [email, digest(invitation), issuer]
  );
}
async function insertAdmin(db, email, password) {
  return db.query(
    `INSERT INTO users(email,password_hash,role) VALUES($1,$2,'admin')
        ON CONFLICT(email) DO NOTHING RETURNING id`,
    [email, await hashPassword(password)]
  );
}
function redeemInvitation(pool, email, invitation, password) {
  return withTransaction(pool, async (tx) => {
    const claimed = await tx.query(
      `DELETE FROM staff_invitations i USING users issuer
        WHERE i.email=$1 AND i.digest=$2 AND i.expires_at>clock_timestamp()
        AND issuer.id=i.issuer AND issuer.role='admin' RETURNING i.email`,
      [email, digest(invitation)]
    );
    if (!claimed.rowCount) return false;
    const user = await insertAdmin(tx, email, password);
    return !!user.rowCount;
  });
}

// apps/api/src/identity/register.ts
import { z } from "zod";
var registrationBody = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).email(),
  password: z.string().min(12).max(128)
});
async function registerCustomer(pool, input) {
  const hash = await hashPassword(input.password);
  const result = await pool.query(
    `INSERT INTO users(email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING RETURNING id, email, role`,
    [input.email, hash]
  );
  return result.rows[0];
}

// apps/api/src/identity/staffRegistration.ts
import { z as z2 } from "zod";
var inviteBody = registrationBody.pick({ email: true });
var signupBody = registrationBody.extend({
  invitation: z2.string().trim().regex(/^[A-Za-z0-9_-]{32}$/)
});
function staffRegistrationRoutes(pool, secret) {
  const router = express.Router();
  const db = new URL(pool.options.connectionString ?? "file:///missing");
  const reviewerSignup = process.env.ALLOW_OPEN_ADMIN_SIGNUP === "1" || process.env.REVIEWER_ADMIN_SIGNUP === "1" && process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) && ["/tickets_test", "/tickets_demo"].includes(db.pathname);
  router.get("/admin-registration-mode", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ mode: reviewerSignup ? "reviewer" : "invitation" });
  });
  router.post(
    "/admin-invitations",
    requireUser(pool, secret, "admin"),
    async (req, res) => {
      const parsed = inviteBody.safeParse(req.body);
      if (!parsed.success) {
        fail(res, 400, "INVALID_INPUT", "Enter a valid email address.");
        return;
      }
      const { email } = parsed.data;
      const invitation = randomBytes2(24).toString("base64url");
      const result = await issueInvitation(
        pool,
        email,
        invitation,
        res.locals.userId
      );
      if (!result.rowCount) {
        fail(res, 409, "CONFLICT", "An account already uses this email.");
        return;
      }
      res.set("Cache-Control", "no-store").status(201).json({ email, invitation, expiresAt: result.rows[0].expiresAt });
    }
  );
  router.post("/admin-register", async (req, res) => {
    if (reviewerSignup && req.body?.invitation === void 0) {
      const parsed2 = registrationBody.safeParse(req.body);
      if (!parsed2.success) {
        fail(
          res,
          400,
          "INVALID_INPUT",
          "Enter a valid email and a password of 12\u2013128 characters."
        );
        return;
      }
      const { email: email2, password: password2 } = parsed2.data;
      const result = await insertAdmin(pool, email2, password2);
      if (!result.rowCount) {
        fail(
          res,
          409,
          "CONFLICT",
          "An account already uses this email. Use a fresh reviewer email."
        );
        return;
      }
      res.status(201).json({ message: "Admin account created. Sign in to continue." });
      return;
    }
    const parsed = signupBody.safeParse(req.body);
    if (!parsed.success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Enter the invited email, invitation code and a 12\u2013128 character password."
      );
      return;
    }
    const { email, invitation, password } = parsed.data;
    const created = await redeemInvitation(pool, email, invitation, password);
    if (!created) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Invitation unavailable. Ask an administrator for a new invitation."
      );
      return;
    }
    res.status(201).json({ message: "Admin account created. Sign in to continue." });
  });
  return router;
}

// apps/api/src/identity/recovery.ts
import express2 from "express";
import { z as z3 } from "zod";

// apps/api/src/verification/codes.ts
import {
  randomInt,
  randomUUID,
  createHmac,
  timingSafeEqual as timingSafeEqual2
} from "node:crypto";
function digest2(secret, id, code) {
  return createHmac("sha256", secret).update(id + ":" + code).digest();
}
async function issueCode(pool, secret, user, scope, destination, quantity2) {
  const id = randomUUID(), code = String(randomInt(1e6)).padStart(6, "0");
  const result = await pool.query(
    `INSERT INTO verification_codes(id,user_id,scope,destination,quantity,digest,expires_at)
    VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '10 minutes')
    ON CONFLICT(user_id,scope) DO UPDATE SET id=excluded.id,destination=excluded.destination,
    quantity=excluded.quantity,digest=excluded.digest,expires_at=excluded.expires_at,attempts=0,issued_at=clock_timestamp()
    WHERE verification_codes.issued_at < clock_timestamp()-interval '60 seconds' RETURNING id`,
    [id, user, scope, destination, quantity2, digest2(secret, id, code)]
  );
  return result.rowCount ? { id, code } : null;
}
async function consumeCode(tx, secret, user, scope, id, code) {
  const { rows } = await tx.query(
    `UPDATE verification_codes SET attempts=attempts+1 WHERE id=$1 AND user_id=$2 AND scope=$3
    AND attempts<5 AND expires_at>clock_timestamp() RETURNING digest,destination,quantity`,
    [id, user, scope]
  );
  if (!rows[0] || !timingSafeEqual2(rows[0].digest, digest2(secret, id, code)))
    return null;
  await tx.query("DELETE FROM verification_codes WHERE id=$1", [id]);
  return rows[0];
}
function discardVerification(pool, id) {
  return pool.query("DELETE FROM verification_codes WHERE id=$1", [id]);
}

// apps/api/src/identity/recovery.repo.ts
async function recoveryUser(pool, email) {
  return (await pool.query("SELECT id,email FROM users WHERE email=$1", [email])).rows[0];
}
function resetWithProof(pool, secret, email, code, password) {
  return withTransaction(pool, async (tx) => {
    const entry = await tx.query(
      "SELECT c.user_id,c.id FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$1 AND c.scope='reset'",
      [email]
    );
    const user = entry.rows[0]?.user_id;
    if (!user || !await consumeCode(tx, secret, user, "reset", entry.rows[0].id, code))
      return false;
    await tx.query(
      "UPDATE users SET password_hash=$2,session_version=session_version+1 WHERE id=$1",
      [user, await hashPassword(password)]
    );
    return true;
  });
}

// apps/api/src/identity/recovery.ts
var proof = z3.strictObject({
  challengeId: z3.uuid(),
  code: z3.string().regex(/^\d{6}$/)
});
var emailBody = z3.strictObject({
  email: z3.string().trim().toLowerCase().max(254).email()
});
function recoveryRoutes(pool, secret, send) {
  const router = express2.Router();
  router.post("/forgot-password", async (req, res) => {
    const parsed = emailBody.safeParse(req.body);
    if (!parsed.success) {
      fail(res, 400, "INVALID_INPUT", "Enter a valid email address.");
      return;
    }
    const user = await recoveryUser(pool, parsed.data.email);
    if (user) {
      const challenge = await issueCode(
        pool,
        secret,
        user.id,
        "reset",
        user.email,
        0
      );
      if (challenge) {
        void send({
          channel: "email",
          to: user.email,
          ...challenge,
          quantity: 0
        }).catch(async () => {
          await discardVerification(pool, challenge.id);
          console.error("Password recovery delivery failed");
        }).catch(() => console.error("Password recovery cleanup failed"));
      }
    }
    res.set("Cache-Control", "no-store").status(202).json({ message: "If the account exists, check your email for a code." });
  });
  router.post("/reset-password", async (req, res) => {
    const input = emailBody.extend({
      code: z3.string().regex(/^\d{6}$/),
      password: z3.string().min(12).max(128)
    }).safeParse(req.body);
    if (!input.success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Enter the six-digit code and a password of 12\u2013128 characters."
      );
      return;
    }
    const { email, code, password } = input.data;
    const success = await resetWithProof(pool, secret, email, code, password);
    if (!success) {
      fail(
        res,
        400,
        "INVALID_INPUT",
        "Invalid or expired code. Request another code."
      );
      return;
    }
    res.sendStatus(204);
  });
  return router;
}

// apps/api/src/verification/delivery.ts
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
function resolveSmsProvider(env) {
  const explicit = env.SMS_PROVIDER?.toLowerCase();
  if (explicit === "twilio" || explicit === "ntfy" || explicit === "webhook") {
    return explicit;
  }
  if (explicit) throw new Error("Unsupported SMS provider");
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM) return "twilio";
  if (env.NTFY_TOPIC) return "ntfy";
  if (env.SMS_WEBHOOK_URL) return "webhook";
  throw new Error("SMS delivery unavailable");
}
async function sendSms(env, fetchFn, msg, text) {
  const provider = resolveSmsProvider(env);
  const signal = AbortSignal.timeout(1e4);
  if (provider === "twilio") {
    const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from } = env;
    if (!sid || !token || !from) throw new Error("SMS delivery unavailable");
    const response = await fetchFn(
      "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Messages.json",
      {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(sid + ":" + token).toString("base64") },
        body: new URLSearchParams({ To: msg.to, From: from, Body: text }),
        signal
      }
    );
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }
  if (provider === "ntfy") {
    const topic = env.NTFY_TOPIC?.trim();
    if (!topic) throw new Error("SMS delivery unavailable");
    const base = (env.NTFY_URL || "https://ntfy.sh").replace(/\/+$/, "");
    const response = await fetchFn(`${base}/${encodeURIComponent(topic)}`, {
      method: "POST",
      headers: { Title: "Ticket Desk Verification", Priority: "high" },
      body: `${text} (for ${msg.to})`,
      signal
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }
  if (provider === "webhook") {
    const webhookUrl = env.SMS_WEBHOOK_URL?.trim();
    if (!webhookUrl) throw new Error("SMS delivery unavailable");
    const headers = { "Content-Type": "application/json" };
    if (env.SMS_WEBHOOK_TOKEN) headers.Authorization = "Bearer " + env.SMS_WEBHOOK_TOKEN;
    const response = await fetchFn(webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: msg.to, message: text, code: msg.code, quantity: msg.quantity, channel: msg.channel }),
      signal
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }
}
function createDeliver(env = process.env, fetchFn = fetch, outboxDir = ".ticket-outbox") {
  return async (msg) => {
    const { channel, to, code, id, quantity: quantity2 } = msg;
    const text = channel === "sms" ? `Ticket Desk: ${code} authorises cancellation of ${quantity2} ticket(s). Expires in 10 minutes.` : `Your Ticket Desk password reset code is ${code}. It expires in 10 minutes.`;
    if (env.OTP_MODE === "local" && env.NODE_ENV !== "production") {
      await mkdir(outboxDir, { recursive: true, mode: 448 });
      await writeFile(join(outboxDir, id + ".txt"), code, { mode: 384 });
      return;
    }
    if (channel === "sms") {
      await sendSms(env, fetchFn, msg, text);
      return;
    }
    const { RESEND_API_KEY: key, RESET_FROM_EMAIL: from } = env;
    if (!key || !from) throw new Error("Email delivery unavailable");
    const response = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: "Reset your Ticket Desk password", text }),
      signal: AbortSignal.timeout(1e4)
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
  };
}
var deliver = createDeliver();

// apps/api/src/verification/cancellationDelivery.ts
function cancellationDelivery(env) {
  if (env.ALLOW_DEMO_OTP === "1" && env.OTP_MODE !== "live") {
    return "demo";
  }
  if (env.OTP_MODE === "local") {
    const db = new URL(env.DATABASE_URL ?? "file:///missing");
    if (env.NODE_ENV === "production" || !["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) || !["/tickets_demo", "/tickets_test"].includes(db.pathname)) {
      throw new Error("Local OTP mode requires a local tickets_demo or tickets_test database and a development server.");
    }
    return "demo";
  }
  if (env.OTP_MODE && env.OTP_MODE !== "live") throw new Error("Use OTP_MODE=local or OTP_MODE=live.");
  return "sms";
}
function cancellationScope(mode, id) {
  return (mode === "demo" ? "demo-cancel:" : "sms-cancel:") + id;
}
function checkSmsSettings(env) {
  if (env.OTP_MODE === "live") {
    const missing = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM"].filter((name) => !env[name]?.trim());
    if (missing.length) throw new Error("Live cancellation SMS requires " + missing.join(", "));
  }
}

// apps/api/src/bookings/bookings.routes.ts
import express3 from "express";

// apps/api/src/bookings/cancellation.repo.ts
async function cancellationRecipient(pool, id, user) {
  const { rows } = await pool.query(
    `SELECT u.mobile,u.password_hash,b.ticket_count-b.cancelled_count AS remaining,
      e.starts_at>clock_timestamp() AS upcoming FROM bookings b JOIN users u ON u.id=b.user_id
      JOIN events e ON e.id=b.event_id WHERE b.id=$1 AND b.user_id=$2`,
    [id, user]
  );
  return rows[0];
}

// apps/api/src/bookings/bookings.routes.ts
import { z as z4 } from "zod";

// apps/api/src/events/events.repo.ts
async function lockEvent(tx, id) {
  const result = await tx.query("SELECT seats_available, ticket_price_minor, archived_at FROM events WHERE id=$1 FOR UPDATE", [id]);
  return result.rows[0];
}
async function bookingWindow(tx, id) {
  const result = await tx.query(`WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
    SELECT at::text AS at, starts_at > at AS open FROM events, instant WHERE id=$1`, [id]);
  return result.rows[0];
}
async function setAvailableSeats(tx, id, seats) {
  await tx.query("UPDATE events SET seats_available=$2 WHERE id=$1", [id, seats]);
}
async function createEvent(pool, input) {
  const { rows } = await pool.query(`
    INSERT INTO events(event_code, name, venue, category, starts_at, ticket_price_minor, seats_available)
    SELECT $1, $2, $3, $4, $5::timestamptz, $6, $7 WHERE $5::timestamptz > clock_timestamp()
    RETURNING id, event_code AS "eventCode", name, venue, category, starts_at AS "startsAt",
              ticket_price_minor AS "ticketPriceMinor", seats_available AS "seatsAvailable",
              seats_available = 0 AS "soldOut", seats_available > 0 AND starts_at > clock_timestamp() AS bookable
  `, [input.eventCode, input.name, input.venue, input.category, input.startsAt, input.ticketPriceMinor, input.seatsAvailable]);
  return rows[0];
}

// apps/api/src/bookings/customerBookings.ts
async function listMyBookings(pool, userId) {
  const { rows } = await pool.query(`
    SELECT b.id, e.id AS "eventId", e.name AS "eventName", e.venue, e.starts_at AS "startsAt",
           b.ticket_count AS tickets, b.unit_price_minor AS "unitPriceMinor",
           b.total_price_minor::text AS "totalPriceMinor", b.status, b.booked_at AS "bookedAt",
           b.cancelled_count AS "cancelledTickets", b.ticket_count-b.cancelled_count AS "remainingTickets", right(u.mobile,4) AS "mobileHint", b.cancelled_at AS "cancelledAt", (b.status='confirmed' AND e.starts_at > statement_timestamp()) AS cancellable
    FROM bookings b JOIN users u ON u.id=b.user_id JOIN events e ON e.id=b.event_id
    WHERE b.user_id=$1 ORDER BY b.booked_at DESC, b.id DESC`, [userId]);
  return rows;
}
function cancelMyBooking(pool, userId, id, secret, proof2, mode) {
  return withTransaction(pool, async (tx) => {
    const lookup = await tx.query("SELECT event_id FROM bookings WHERE id=$1 AND user_id=$2", [id, userId]);
    if (!lookup.rowCount) return "BOOKING_NOT_FOUND";
    const eventId = lookup.rows[0].event_id;
    const event = await lockEvent(tx, eventId);
    const locked = await tx.query("SELECT status,ticket_count,cancelled_count FROM bookings WHERE id=$1 AND user_id=$2 FOR UPDATE", [id, userId]);
    const booking = locked.rows[0];
    if (!event || !booking) return "BOOKING_NOT_FOUND";
    if (booking.status === "cancelled") return "ALREADY_CANCELLED";
    const window = await bookingWindow(tx, eventId);
    if (!window.open) return "EVENT_STARTED";
    const available = booking.ticket_count - booking.cancelled_count;
    let quantity2 = available;
    if (proof2) {
      const verified = await consumeCode(tx, secret, userId, cancellationScope(mode, id), proof2.challengeId, proof2.code);
      if (!verified) return "INVALID_CODE";
      quantity2 = verified.quantity;
      if (quantity2 > available) return "INVALID_QUANTITY";
      if (mode === "sms") {
        const phone = await tx.query("UPDATE users SET mobile=$2 WHERE id=$1 AND (mobile IS NULL OR mobile=$2)", [userId, verified.destination]);
        if (!phone.rowCount) return "PHONE_CHANGED";
      }
    }
    const remaining = available - quantity2;
    const status = remaining === 0 ? "cancelled" : "confirmed";
    await tx.query(`UPDATE bookings SET cancelled_count=cancelled_count+$2,status=$3,
      cancelled_at=CASE WHEN $3='cancelled' THEN $4::timestamptz ELSE NULL END WHERE id=$1`, [id, quantity2, status, window.at]);
    await setAvailableSeats(tx, eventId, event.seats_available + quantity2);
    return { id, status, remainingTickets: remaining, cancelledNow: quantity2 };
  });
}

// apps/api/src/bookings/bookings.routes.ts
var selection = z4.strictObject({
  quantity: z4.number().int().positive(),
  mobile: z4.string().regex(/^\+[1-9]\d{7,14}$/).optional(),
  password: z4.string().max(128).optional()
});
function bookingsRoutes(pool, secret, send, verifiedCancellation) {
  const mode = cancellationDelivery({
    ...process.env,
    DATABASE_URL: pool.options.connectionString
  });
  const demo = mode === "demo";
  const router = express3.Router();
  router.use(requireUser(pool, secret), express3.json({ limit: "4kb" }));
  router.get("/me", async (_req, res) => {
    res.set("Cache-Control", "no-store").json({
      items: await listMyBookings(pool, res.locals.userId),
      verifiedCancellation,
      localDelivery: demo
    });
  });
  router.param("id", (req, res, next, id) => {
    if (z4.uuid().safeParse(id).success) next();
    else fail(res, 400, "INVALID_INPUT", "Invalid booking ID.");
  });
  router.post(
    "/:id/cancel-code",
    limitRequests(20, 6e5),
    async (req, res) => {
      if (!verifiedCancellation) {
        fail(res, 404, "NOT_FOUND", "Route not found.");
        return;
      }
      const user = res.locals.userId, id = req.params.id;
      const parsed = selection.safeParse(req.body);
      if (!parsed.success) {
        fail(
          res,
          400,
          "INVALID_INPUT",
          "Enter a valid quantity and mobile number with country code."
        );
        return;
      }
      const { quantity: quantity2, mobile, password } = parsed.data;
      const row = await cancellationRecipient(pool, id, user);
      if (!row) {
        fail(res, 404, "BOOKING_NOT_FOUND", "Booking not found.");
        return;
      }
      if (!row.upcoming || quantity2 > row.remaining) {
        fail(res, 409, "CONFLICT", "These tickets cannot be cancelled.");
        return;
      }
      if (!row.mobile && (!demo && !mobile || !password || !await verifyPassword(password, row.password_hash))) {
        fail(
          res,
          403,
          "VERIFICATION_REQUIRED",
          "Enter your current password to link a mobile number."
        );
        return;
      }
      const to = demo ? "demo" : row.mobile ?? mobile;
      const challenge = await issueCode(
        pool,
        secret,
        user,
        cancellationScope(mode, id),
        to,
        quantity2
      );
      if (!challenge) {
        fail(
          res,
          429,
          "RATE_LIMITED",
          "Wait one minute before requesting another code."
        );
        return;
      }
      try {
        if (!demo) await send({ channel: "sms", to, ...challenge, quantity: quantity2 });
      } catch {
        await discardVerification(pool, challenge.id);
        fail(
          res,
          503,
          "DELIVERY_UNAVAILABLE",
          "SMS delivery is unavailable. Your tickets are still valid."
        );
        return;
      }
      res.set("Cache-Control", "no-store").status(202).json(
        demo ? { challengeId: challenge.id, demoCode: challenge.code } : { challengeId: challenge.id, mobileHint: to.slice(-4) }
      );
    }
  );
  router.post("/:id/cancel", async (req, res) => {
    const noBody = req.body === void 0 && !req.headers["transfer-encoding"] && Number(req.headers["content-length"] ?? 0) === 0;
    const full = noBody || z4.strictObject({}).safeParse(req.body).success;
    const code = proof.safeParse(req.body);
    if (!full && (!verifiedCancellation || !code.success)) {
      res.status(400).json({
        error: {
          code: "INVALID_CODE",
          message: "Invalid cancellation request.",
          requestId: res.locals.requestId
        }
      });
      return;
    }
    const result = await cancelMyBooking(
      pool,
      res.locals.userId,
      req.params.id,
      secret,
      code.data,
      mode
    );
    if (typeof result !== "string") {
      res.json({ booking: result });
      return;
    }
    const errors2 = {
      BOOKING_NOT_FOUND: [404, "Booking not found."],
      ALREADY_CANCELLED: [409, "All tickets were already cancelled."],
      EVENT_STARTED: [409, "This event has started."],
      INVALID_CODE: [400, "Enter a valid, unused verification code."],
      INVALID_QUANTITY: [409, "Ticket quantity changed. Request another code."],
      PHONE_CHANGED: [409, "Your linked number changed. Request another code."]
    };
    const [status, message] = errors2[result];
    res.status(status).json({
      error: { code: result, message, requestId: res.locals.requestId }
    });
  });
  return router;
}

// apps/api/src/events/manage.routes.ts
import express4 from "express";
import { z as z6 } from "zod";

// apps/api/src/events/manageEvent.ts
async function confirmedSeats(tx, id) {
  const result = await tx.query(
    "SELECT coalesce(sum(ticket_count-cancelled_count),0) AS n FROM bookings WHERE event_id=$1 AND status='confirmed'",
    [id]
  );
  return Number(result.rows[0].n);
}
async function manageEvent(pool, id, operation, fields, seatsToAdd) {
  return await withTransaction(pool, async (tx) => {
    const { rows } = await tx.query(
      "SELECT seats_available FROM events WHERE id=$1 AND archived_at IS NULL FOR UPDATE",
      [id]
    );
    if (!rows.length) return "NOT_FOUND";
    if (seatsToAdd !== void 0) {
      const seats = rows[0].seats_available + seatsToAdd;
      if (seats + await confirmedSeats(tx, id) > 2147483647)
        return "CAPACITY_LIMIT";
      await tx.query("UPDATE events SET seats_available=$2 WHERE id=$1", [
        id,
        seats
      ]);
      return { seatsAvailable: seats };
    }
    const timing = await tx.query(
      `SELECT starts_at > clock_timestamp() AS upcoming,
              $2::timestamptz IS DISTINCT FROM starts_at AS changed, $2::timestamptz > clock_timestamp() AS valid
              FROM events WHERE id=$1`,
      [id, fields?.startsAt]
    );
    const { upcoming, changed, valid } = timing.rows[0];
    const rescheduling = Boolean(fields?.startsAt && changed);
    if (rescheduling && (!upcoming || !valid)) return "INVALID_INPUT";
    if ((rescheduling || operation === "archive" && upcoming) && await confirmedSeats(tx, id) > 0)
      return "EVENT_HAS_ACTIVE_BOOKINGS";
    if (!fields)
      await tx.query(
        "UPDATE events SET archived_at=clock_timestamp() WHERE id=$1",
        [id]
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
          fields.ticketPriceMinor
        ]
      );
    return "DONE";
  });
}

// apps/api/src/events/event.schema.ts
import { z as z5 } from "zod";
var quantity = z5.number().int().min(0).max(2147483647);
var label = z5.string().trim().min(1).max(200);
var createEventBody = z5.strictObject({
  eventCode: z5.string().trim().min(1).max(64).regex(/^[A-Za-z0-9-]+$/).toUpperCase(),
  name: label,
  venue: label,
  category: label,
  startsAt: z5.iso.datetime({ offset: true }),
  ticketPriceMinor: quantity,
  seatsAvailable: quantity
});

// apps/api/src/events/manage.routes.ts
var edits = createEventBody.omit({ seatsAvailable: true }).partial().refine((v) => Object.keys(v).length > 0);
var addition = z6.strictObject({
  seats: z6.number().int().positive().max(2147483647)
});
function manageRoutes(pool, secret) {
  const router = express4.Router();
  const admin = requireUser(pool, secret, "admin");
  const parse = express4.json({ limit: "8kb" });
  const codes = {
    INVALID_INPUT: [400, "Check the event details and date."],
    NOT_FOUND: [404, "Event not found."],
    EVENT_HAS_ACTIVE_BOOKINGS: [
      409,
      "Confirmed tickets prevent archiving or rescheduling this event."
    ],
    EVENT_CODE_IN_USE: [409, "Choose a unique event code."],
    CAPACITY_LIMIT: [409, "The total seat capacity is too large."]
  };
  function change(operation) {
    return async (req, res) => {
      const id = z6.uuid().safeParse(req.params.id);
      const edit = operation === "edit" ? edits.safeParse(req.body) : void 0;
      const add = operation === "add" ? addition.safeParse(req.body) : void 0;
      let outcome = "INVALID_INPUT";
      if (id.success && edit?.success !== false && add?.success !== false) {
        try {
          outcome = await manageEvent(
            pool,
            id.data,
            operation,
            edit?.data,
            add?.data.seats
          );
        } catch (error) {
          const e = error;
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
      res.status(status).json({
        error: { code: outcome, message, requestId: res.locals.requestId }
      });
    };
  }
  router.put("/:id", admin, parse, change("edit"));
  router.delete("/:id", admin, change("archive"));
  router.post("/:id/add-seats", admin, parse, change("add"));
  return router;
}

// apps/api/src/bookings/book.route.ts
import { z as z7 } from "zod";

// apps/api/src/bookings/bookings.repo.ts
async function insertBooking(tx, userId, eventId, tickets, price, at) {
  const result = await tx.query(`INSERT INTO bookings
    (user_id,event_id,ticket_count,unit_price_minor,total_price_minor,booked_at)
    VALUES ($1,$2,$3::integer,$4::integer,$3::integer::bigint * $4::integer,$5)
    RETURNING id`, [userId, eventId, tickets, price, at]);
  return result.rows[0].id;
}

// apps/api/src/bookings/booking.rules.ts
function remainingSeats(available, requested) {
  if (!Number.isSafeInteger(requested) || requested < 1) {
    throw new Error("INVALID_TICKET_COUNT");
  }
  if (requested > available) throw new Error("INSUFFICIENT_SEATS");
  return available - requested;
}

// apps/api/src/bookings/bookTickets.ts
function bookTickets(pool, userId, eventId, tickets) {
  return withTransaction(pool, async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (!event || event.archived_at) throw new Error("EVENT_NOT_FOUND");
    const window = await bookingWindow(tx, eventId);
    if (!window.open) throw new Error("EVENT_STARTED");
    const seats = remainingSeats(event.seats_available, tickets);
    await setAvailableSeats(tx, eventId, seats);
    return insertBooking(tx, userId, eventId, tickets, event.ticket_price_minor, window.at);
  });
}

// apps/api/src/bookings/book.route.ts
var bookingBody = z7.strictObject({ tickets: z7.number().int().min(1).max(2147483647) });
var eventIdSchema = z7.uuid();
var bookingErrors = /* @__PURE__ */ new Map([
  ["INSUFFICIENT_SEATS", [409, "There are too few seats left for this booking."]],
  ["EVENT_STARTED", [409, "Booking closed when the event started."]],
  ["EVENT_NOT_FOUND", [404, "Event not found."]]
]);
function bookEvent(pool) {
  return async (req, res) => {
    const requestId = res.locals.requestId;
    const eventId = eventIdSchema.safeParse(req.params.id);
    const input = bookingBody.safeParse(req.body);
    if (!eventId.success || !input.success) {
      res.status(400).json({ error: { code: "INVALID_INPUT", message: "Supply a valid event ID and a positive whole ticket count.", requestId } });
      return;
    }
    try {
      const id = await bookTickets(pool, res.locals.userId, eventId.data, input.data.tickets);
      res.status(201).json({ booking: { id, eventId: eventId.data, tickets: input.data.tickets, status: "confirmed" } });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      const failure = bookingErrors.get(error.message);
      if (!failure) throw error;
      const [status, message] = failure;
      res.status(status).json({ error: { code: error.message, message, requestId } });
    }
  };
}

// apps/api/src/events/event.routes.ts
import express5 from "express";

// apps/api/src/events/catalogue.ts
import { z as z8 } from "zod";
var textFilter = z8.string().trim().min(1).max(200).optional();
var instant = z8.iso.datetime({ offset: true }).refine(
  (value) => !/\.\d{4}/.test(value),
  "Use at most millisecond precision."
).optional();
function integer(min, max) {
  return z8.string().regex(/^\d+$/).transform(Number).pipe(z8.number().int().min(min).max(max));
}
var dayBoundary = (through) => z8.union([
  z8.iso.date().transform(
    (day) => new Date(
      Date.parse(day + "T00:00:00+05:30") + (through ? 864e5 : 0)
    ).toISOString()
  ),
  instant
]);
var queryFields = z8.strictObject({
  name: textFilter,
  venue: textFilter,
  category: textFilter,
  dateFrom: dayBoundary(false),
  dateTo: dayBoundary(true),
  minPrice: integer(0, 2147483647).optional(),
  maxPrice: integer(0, 2147483647).optional(),
  page: integer(1, 2147483647).default(1),
  pageSize: integer(1, 100).default(20)
}).refine(
  (q) => !q.dateFrom || !q.dateTo || Date.parse(q.dateFrom) < Date.parse(q.dateTo),
  { message: "dateFrom must precede dateTo", path: ["dateTo"] }
).refine(
  (q) => q.minPrice === void 0 || q.maxPrice === void 0 || q.minPrice <= q.maxPrice,
  { message: "maxPrice must be at least minPrice", path: ["maxPrice"] }
);
var catalogueQuery = z8.preprocess((input) => {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  return Object.fromEntries(
    Object.entries(input).filter(
      ([key, value]) => !(key in queryFields.shape && typeof value === "string" && !value.trim())
    )
  );
}, queryFields);
async function listUpcomingEvents(pool, q) {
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
      (q.page - 1) * q.pageSize
    ]
  );
  const { serverTime, total, items } = rows[0];
  return {
    serverTime,
    total: Number(total),
    items,
    page: q.page,
    pageSize: q.pageSize
  };
}

// apps/api/src/events/event.routes.ts
function eventRoutes(pool, secret) {
  const router = express5.Router();
  router.get(["/", "/search"], requireUser(pool, secret), async (req, res) => {
    const parsed = catalogueQuery.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: {
        code: "INVALID_FILTERS",
        message: "Check the search filters and page range.",
        fields: parsed.error.flatten().fieldErrors,
        requestId: res.locals.requestId
      } });
      return;
    }
    res.json(await listUpcomingEvents(pool, parsed.data));
  });
  router.post("/", requireUser(pool, secret, "admin"), express5.json({ limit: "8kb" }), async (req, res) => {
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
      const failure = error;
      if (failure.code !== "23505" || failure.constraint !== "events_event_code_key") throw error;
      res.status(409).json({ error: { code: "EVENT_CODE_IN_USE", message: "Choose a unique event code.", requestId } });
    }
  });
  router.post("/:id/book", requireUser(pool, secret), express5.json({ limit: "8kb" }), bookEvent(pool));
  router.use(manageRoutes(pool, secret));
  return router;
}

// apps/api/src/app.ts
import express6 from "express";
import helmet from "helmet";
import { randomUUID as randomUUID2 } from "node:crypto";

// apps/api/src/identity/login.ts
import { SignJWT } from "jose";
import { z as z9 } from "zod";
var loginBody = registrationBody.extend({ password: z9.string().min(1).max(128) });
function loadJwtSecret(value) {
  if (!value || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error("Set JWT_SECRET to 32 random bytes encoded as 64 hex characters");
  }
  return Buffer.from(value, "hex");
}
async function authenticate(pool, input, secret) {
  const { rows } = await pool.query("SELECT id, role, password_hash, session_version FROM users WHERE email = $1", [input.email]);
  const user = rows[0];
  const matches = await verifyPassword(input.password, user?.password_hash);
  if (!user || !matches) return null;
  return new SignJWT({ role: user.role, ver: user.session_version }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setSubject(user.id).setIssuer(tokenIssuer).setAudience(tokenAudience).setIssuedAt().setExpirationTime("1h").sign(secret);
}

// apps/api/src/app.ts
function createApp(pool, jwtSecret, send = deliver, verifiedCancellation = process.env.VERIFIED_CANCELLATION === "1") {
  const app = express6();
  app.use(helmet());
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID2();
    next();
  });
  for (const [path, limit] of Object.entries({
    register: 60,
    login: 30,
    "admin-register": 30,
    "admin-invitations": 30,
    "forgot-password": 10,
    "reset-password": 10
  })) {
    app.post("/api/auth/" + path, limitRequests(limit));
  }
  app.use("/api/auth", express6.json({ limit: "8kb" }));
  app.post("/api/auth/register", async (req, res) => {
    const requestId = res.locals.requestId;
    const parsed = registrationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "INVALID_INPUT",
          message: "Supply only a valid email and a password of 12\u2013128 characters.",
          requestId
        }
      });
      return;
    }
    const user = await registerCustomer(pool, parsed.data);
    if (!user) {
      res.status(409).json({
        error: {
          code: "EMAIL_IN_USE",
          message: "This email is already registered.",
          requestId
        }
      });
      return;
    }
    res.status(201).json({ user });
  });
  app.post("/api/auth/login", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const requestId = res.locals.requestId;
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: {
          code: "INVALID_INPUT",
          message: "Supply an email and password.",
          requestId
        }
      });
      return;
    }
    const accessToken = await authenticate(pool, parsed.data, jwtSecret);
    if (!accessToken) {
      res.status(401).json({
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
          requestId
        }
      });
      return;
    }
    res.json({ accessToken, tokenType: "Bearer", expiresIn: 3600 });
  });
  app.use("/api/auth", staffRegistrationRoutes(pool, jwtSecret));
  app.use("/api/auth", recoveryRoutes(pool, jwtSecret, send));
  app.use("/api/events", eventRoutes(pool, jwtSecret));
  app.use(
    "/api/bookings",
    bookingsRoutes(pool, jwtSecret, send, verifiedCancellation)
  );
  app.use((_req, res) => fail(res, 404, "NOT_FOUND", "Route not found."));
  const handleError = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (["55P03", "57014"].includes(error.code)) {
      res.set("Retry-After", "1");
      fail(
        res,
        503,
        "DATABASE_BUSY",
        "The database is busy. Please retry shortly."
      );
      return;
    }
    const status = error.type === "entity.parse.failed" ? 400 : error.type === "entity.too.large" ? 413 : 500;
    const code = status === 500 ? "INTERNAL_ERROR" : "INVALID_BODY";
    res.status(status).json({
      error: {
        code,
        message: status === 500 ? "Request failed." : "Invalid request body.",
        requestId: res.locals.requestId
      }
    });
  };
  app.use(handleError);
  return app;
}

// apps/api/src/vercel.ts
var cachedPool = null;
var cachedApp = null;
var bootstrapPromise = null;
async function ensureSchemaAndSeed(pool) {
  const { rows } = await pool.query(
    "SELECT to_regclass('public.events') AS tbl"
  );
  if (!rows[0]?.tbl) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text UNIQUE NOT NULL,
        password_hash text NOT NULL,
        role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
        mobile text,
        session_version integer NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_code text UNIQUE NOT NULL,
        name text NOT NULL,
        venue text NOT NULL,
        category text NOT NULL,
        starts_at timestamptz NOT NULL,
        archived_at timestamptz,
        ticket_price_minor integer NOT NULL CHECK (ticket_price_minor >= 0),
        seats_available integer NOT NULL CHECK (seats_available >= 0)
      );
      CREATE TABLE IF NOT EXISTS bookings (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES users,
        event_id uuid NOT NULL REFERENCES events,
        ticket_count integer NOT NULL CHECK (ticket_count > 0),
        unit_price_minor integer NOT NULL CHECK (unit_price_minor >= 0),
        total_price_minor bigint NOT NULL CHECK (total_price_minor = ticket_count::bigint * unit_price_minor),
        booked_at timestamptz NOT NULL,
        cancelled_at timestamptz,
        status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
        cancelled_count integer NOT NULL DEFAULT 0,
        CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL)),
        CONSTRAINT cancelled_quantity CHECK (cancelled_count BETWEEN 0 AND ticket_count)
      );
      CREATE TABLE IF NOT EXISTS verification_codes (
        id uuid PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        scope text NOT NULL,
        destination text NOT NULL,
        quantity integer NOT NULL,
        digest bytea NOT NULL,
        issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        expires_at timestamptz NOT NULL,
        attempts integer NOT NULL DEFAULT 0,
        UNIQUE(user_id, scope)
      );
      CREATE TABLE IF NOT EXISTS staff_invitations (
        email text PRIMARY KEY,
        digest bytea NOT NULL,
        expires_at timestamptz NOT NULL,
        issuer uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS events_upcoming_order ON events (starts_at, id) WHERE archived_at IS NULL;
      CREATE INDEX IF NOT EXISTS bookings_user_history ON bookings (user_id, booked_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS bookings_confirmed_event ON bookings (event_id) WHERE status = 'confirmed';
    `);
  }
  const countRes = await pool.query("SELECT COUNT(*)::int AS total FROM events");
  if ((countRes.rows[0]?.total ?? 0) === 0) {
    await pool.query(`
      INSERT INTO events(event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
      SELECT code,name,venue,genre,
        (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date+days)+time '19:30') AT TIME ZONE 'Asia/Kolkata',
        price,seats
      FROM (VALUES
        ('DEMO-SYMPH','Sitar & Synth Live','NCPA Tata Theatre \xB7 Mumbai','concert',3,125000,12),
        ('DEMO-BAUL','Baul After Dark','Courtyard Stage \xB7 Kolkata','concert',4,45000,80),
        ('DEMO-JAZZ','Sufi Qawwali Night','Haveli Courtyard \xB7 Delhi','concert',5,25000,18),
        ('DEMO-MIC','The Late Mic','Basement Club \xB7 Pune','comedy',6,35000,55),
        ('DEMO-DRAMA','Rasa Rangam: Natya Evening','Prithvi Courtyard \xB7 Mumbai','theatre',7,65000,22),
        ('DEMO-KATHAK','Kathak at Dusk','Open Courtyard \xB7 Jaipur','theatre',8,40000,60),
        ('DEMO-DHOL','Dhol & Bass','Warehouse Stage \xB7 Mumbai','concert',9,65000,120),
        ('DEMO-TECH','Bengaluru Indie Tech & Audio','Indiranagar Studio \xB7 Bengaluru','conference',10,0,35),
        ('DEMO-CRICKET','Sunday Cricket Social','Riverside Ground \xB7 Ahmedabad','sports',11,20000,100),
        ('DEMO-PRINT','Block Print Studio','Makers Hall \xB7 Jaipur','workshop',12,50000,18),
        ('DEMO-ARENA','Pro Kabaddi Fan Night','Sardar Indoor Arena \xB7 Ahmedabad','sports',13,85000,40),
        ('DEMO-INDIE','Indie Under the Stars','Terrace Stage \xB7 Bengaluru','concert',14,55000,96),
        ('DEMO-STAGE','Chhau & Folk Stage','Rabindra Sadan \xB7 Kolkata','theatre',15,40000,12),
        ('DEMO-AI','India Creative Systems Forum','T-Hub Auditorium \xB7 Hyderabad','conference',16,150000,28),
        ('DEMO-ACOUSTIC','Tabla & Flute Jugalbandi','Music Academy \xB7 Chennai','concert',20,95000,15),
        ('DEMO-RUN','Mumbai Coastal Night Run','Marine Drive \xB7 Mumbai','sports',24,50000,60)
      ) AS demo(code,name,venue,genre,days,price,seats)
      ON CONFLICT (event_code) DO NOTHING
    `);
  }
}
function getRuntime() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  if (!cachedApp || !cachedPool) {
    if (process.env.VERIFIED_CANCELLATION === "1") {
      checkSmsSettings(process.env);
    }
    const jwtSecret = loadJwtSecret(process.env.JWT_SECRET);
    cachedPool = createPool(connectionString);
    cachedApp = createApp(cachedPool, jwtSecret);
  }
  return { pool: cachedPool, app: cachedApp };
}
async function handler(req, res) {
  const runtime = getRuntime();
  if (!runtime) {
    res.status(503).json({
      error: {
        code: "DATABASE_NOT_CONFIGURED",
        message: "Set DATABASE_URL and JWT_SECRET in your Vercel project environment variables."
      }
    });
    return;
  }
  if (!bootstrapPromise) {
    bootstrapPromise = ensureSchemaAndSeed(runtime.pool).catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  await bootstrapPromise;
  return runtime.app(req, res);
}
export {
  handler as default
};
