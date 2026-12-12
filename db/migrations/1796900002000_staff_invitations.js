export const up = pgm => pgm.sql(`
  CREATE TABLE staff_invitations (
    email text PRIMARY KEY,
    digest bytea NOT NULL,
    expires_at timestamptz NOT NULL,
    issuer uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE
  );
`);
export const down = pgm => pgm.dropTable("staff_invitations");
