import pg from "pg";

export function createPool(connectionString: string) {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 10000,
  });
  // pg discards failed idle clients and opens replacements on demand.
  pool.on("error", (error) =>
    console.error("Idle PostgreSQL connection closed", error.message),
  );
  return pool;
}
