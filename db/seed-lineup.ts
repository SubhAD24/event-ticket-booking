import pg from "pg";

const url=new URL(process.env.DATABASE_URL ?? "file:///missing");
if (!["localhost","127.0.0.1","[::1]"].includes(url.hostname) || !["/tickets_demo","/tickets_test"].includes(url.pathname)) {
  throw new Error("Use a local tickets_demo or tickets_test database.");
}
const pool=new pg.Pool({connectionString:url.href});
try {
  await pool.query(`INSERT INTO events(event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
    SELECT code,name,venue,genre,
      (((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata')::date+days)+time '19:30') AT TIME ZONE 'Asia/Kolkata',
      price,seats FROM (VALUES
        ('DEMO-BAUL','Baul After Dark','Courtyard Stage · Kolkata','concert',3,45000,80),
        ('DEMO-DHOL','Dhol & Bass','Warehouse Stage · Mumbai','concert',7,65000,120),
        ('DEMO-INDIE','Indie Under the Stars','Terrace Stage · Bengaluru','concert',10,55000,96),
        ('DEMO-MIC','The Late Mic','Basement Club · Pune','comedy',4,35000,55),
        ('DEMO-KATHAK','Kathak at Dusk','Open Courtyard · Jaipur','theatre',6,40000,60),
        ('DEMO-CRICKET','Sunday Cricket Social','Riverside Ground · Ahmedabad','sports',8,20000,100),
        ('DEMO-PRINT','Block Print Studio','Makers Hall · Jaipur','workshop',9,50000,18)
      ) AS shows(code,name,venue,genre,days,price,seats)
    ON CONFLICT(event_code) DO NOTHING`);
  console.log("Concert demo events ready.");
} finally {await pool.end();}
