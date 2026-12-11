import pg from "pg";

const address = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL);
if (!address || !["localhost","127.0.0.1"].includes(address.hostname) || !["/tickets_demo","/tickets_test"].includes(address.pathname)) {
  throw new Error("Use the local demo or test database.");
}
const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw new Error("Supply the email of a registered local demo account.");
const pool = new pg.Pool({connectionString: address.href});
try {
  const result = await pool.query("UPDATE users SET role='admin' WHERE email=$1 RETURNING email", [email]);
  if (!result.rowCount) throw new Error("Register that email in the local app first.");
  console.log("Local admin enabled. Sign out and sign back in.");
} finally { await pool.end(); }
