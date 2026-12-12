export const up = pgm => pgm.sql(`
  CREATE INDEX events_upcoming_order ON events (starts_at, id) WHERE archived_at IS NULL;
  CREATE INDEX bookings_user_history ON bookings (user_id, booked_at DESC, id DESC);
  CREATE INDEX bookings_confirmed_event ON bookings (event_id) WHERE status = 'confirmed';
`);
export const down = pgm => pgm.sql("DROP INDEX bookings_confirmed_event, bookings_user_history, events_upcoming_order");
