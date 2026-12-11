import pg from "pg";
const url = process.env.DATABASE_URL;
if (!url || !["tickets_demo","tickets_test"].includes(new URL(url).pathname.slice(1))) {
  throw new Error("Select the local tickets_demo or tickets_test database first.");
}
const pool = new pg.Pool({ connectionString: url });
try {
  await pool.query(`INSERT INTO events(event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
    SELECT code,name,venue,category,clock_timestamp()+days*interval '1 day',price,seats
    FROM (VALUES
      ('DEMO-JAZZ','Rooftop Jazz Session','Garden Terrace','concert',5,25000,18),
      ('DEMO-TECH','Open Source Meetup','Studio Hall','conference',9,0,35),
      ('DEMO-STAGE','Scenes After Sunset','Black Box Theatre','theatre',14,40000,12)
    ) AS demo(code,name,venue,category,days,price,seats)
    ON CONFLICT (event_code) DO NOTHING`);
  console.log("Demo events available. Existing events and bookings were preserved.");
} finally { await pool.end(); }
