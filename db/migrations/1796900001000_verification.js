export const up = pgm => pgm.sql(`
  ALTER TABLE users ADD COLUMN mobile text, ADD COLUMN session_version integer NOT NULL DEFAULT 0;
  ALTER TABLE bookings ADD COLUMN cancelled_count integer NOT NULL DEFAULT 0;
  UPDATE bookings SET cancelled_count=ticket_count WHERE status='cancelled';
  ALTER TABLE bookings ADD CONSTRAINT cancelled_quantity CHECK (cancelled_count BETWEEN 0 AND ticket_count);
  CREATE TABLE verification_codes (
    id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    scope text NOT NULL, destination text NOT NULL, quantity integer NOT NULL,
    digest bytea NOT NULL, issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0, UNIQUE(user_id,scope)
  );
`);
export const down = pgm => pgm.sql(`
  DROP TABLE verification_codes;
  ALTER TABLE bookings DROP COLUMN cancelled_count;
  ALTER TABLE users DROP COLUMN mobile, DROP COLUMN session_version;
`);
