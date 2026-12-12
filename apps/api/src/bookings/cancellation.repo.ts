import type { Pool } from "pg";
export async function cancellationRecipient(
  pool: Pool,
  id: string,
  user: string,
) {
  const { rows } = await pool.query(
    `SELECT u.mobile,u.password_hash,b.ticket_count-b.cancelled_count AS remaining,
      e.starts_at>clock_timestamp() AS upcoming FROM bookings b JOIN users u ON u.id=b.user_id
      JOIN events e ON e.id=b.event_id WHERE b.id=$1 AND b.user_id=$2`,
    [id, user],
  );
  return rows[0];
}
