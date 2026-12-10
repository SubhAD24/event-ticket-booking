export const up = (pgm) => pgm.sql(`
  CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    email text UNIQUE NOT NULL,
    password_hash text NOT NULL,
    role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin'))
  );
  CREATE TABLE events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_code text UNIQUE NOT NULL,
    name text NOT NULL, venue text NOT NULL, category text NOT NULL,
    starts_at timestamptz NOT NULL, archived_at timestamptz,
    ticket_price_minor integer NOT NULL CHECK (ticket_price_minor >= 0),
    seats_available integer NOT NULL CHECK (seats_available >= 0)
  );
  CREATE TABLE bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users, event_id uuid NOT NULL REFERENCES events,
    ticket_count integer NOT NULL CHECK (ticket_count > 0),
    unit_price_minor integer NOT NULL CHECK (unit_price_minor >= 0),
    total_price_minor bigint NOT NULL CHECK (total_price_minor = ticket_count::bigint * unit_price_minor),
    booked_at timestamptz NOT NULL, cancelled_at timestamptz,
    status text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled')),
    CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL))
  );
`);
export const down = (pgm) => pgm.sql("DROP TABLE bookings, events, users");
