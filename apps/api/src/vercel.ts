import type { Request, Response } from "express";
import type { Pool } from "pg";
import { createPool } from "./db/pool.ts";
import { createApp } from "./app.ts";
import { loadJwtSecret } from "./identity/login.ts";
import { checkSmsSettings } from "./verification/cancellationDelivery.ts";

let cachedPool: Pool | null = null;
let cachedApp: ((req: Request, res: Response) => unknown) | null = null;
let bootstrapPromise: Promise<void> | null = null;

async function ensureSchemaAndSeed(pool: Pool) {
  const { rows } = await pool.query<{ tbl: string | null }>(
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

  const countRes = await pool.query<{ total: number }>("SELECT COUNT(*)::int AS total FROM events");
  if ((countRes.rows[0]?.total ?? 0) === 0) {
    await pool.query(`
      INSERT INTO events(event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
      SELECT code,name,venue,genre,
        (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date+days)+time '19:30') AT TIME ZONE 'Asia/Kolkata',
        price,seats
      FROM (VALUES
        ('DEMO-SYMPH','Sitar & Synth Live','NCPA Tata Theatre · Mumbai','concert',3,125000,12),
        ('DEMO-BAUL','Baul After Dark','Courtyard Stage · Kolkata','concert',4,45000,80),
        ('DEMO-JAZZ','Sufi Qawwali Night','Haveli Courtyard · Delhi','concert',5,25000,18),
        ('DEMO-MIC','The Late Mic','Basement Club · Pune','comedy',6,35000,55),
        ('DEMO-DRAMA','Rasa Rangam: Natya Evening','Prithvi Courtyard · Mumbai','theatre',7,65000,22),
        ('DEMO-KATHAK','Kathak at Dusk','Open Courtyard · Jaipur','theatre',8,40000,60),
        ('DEMO-DHOL','Dhol & Bass','Warehouse Stage · Mumbai','concert',9,65000,120),
        ('DEMO-TECH','Bengaluru Indie Tech & Audio','Indiranagar Studio · Bengaluru','conference',10,0,35),
        ('DEMO-CRICKET','Sunday Cricket Social','Riverside Ground · Ahmedabad','sports',11,20000,100),
        ('DEMO-PRINT','Block Print Studio','Makers Hall · Jaipur','workshop',12,50000,18),
        ('DEMO-ARENA','Pro Kabaddi Fan Night','Sardar Indoor Arena · Ahmedabad','sports',13,85000,40),
        ('DEMO-INDIE','Indie Under the Stars','Terrace Stage · Bengaluru','concert',14,55000,96),
        ('DEMO-STAGE','Chhau & Folk Stage','Rabindra Sadan · Kolkata','theatre',15,40000,12),
        ('DEMO-AI','India Creative Systems Forum','T-Hub Auditorium · Hyderabad','conference',16,150000,28),
        ('DEMO-ACOUSTIC','Tabla & Flute Jugalbandi','Music Academy · Chennai','concert',20,95000,15),
        ('DEMO-RUN','Mumbai Coastal Night Run','Marine Drive · Mumbai','sports',24,50000,60)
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

export default async function handler(req: Request, res: Response) {
  const runtime = getRuntime();
  if (!runtime) {
    res.status(503).json({
      error: {
        code: "DATABASE_NOT_CONFIGURED",
        message: "Set DATABASE_URL and JWT_SECRET in your Vercel project environment variables.",
      },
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
