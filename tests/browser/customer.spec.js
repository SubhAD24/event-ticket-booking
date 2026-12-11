import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

test("a customer books two tickets and cancels, restoring availability", async ({ page }, testInfo) => {
  const database = new URL(process.env.TEST_DATABASE_URL || "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test");
  if (!["localhost", "127.0.0.1"].includes(database.hostname) || database.pathname !== "/tickets_test") {
    throw new Error("Use the local tickets_test database for the browser test.");
  }
  const pool = new pg.Pool({ connectionString: database.href, connectionTimeoutMillis: 5000 });
  const id = randomUUID();
  const email = "browser-" + id + "@example.test";
  const name = "Live at the Garden · " + id.slice(0, 8);
  const screens = new URL("../../docs/screenshots/", import.meta.url);
  async function capture(label) {
    await mkdir(screens, { recursive: true });
    const path = fileURLToPath(new URL(label + ".png", screens));
    await page.screenshot({ path, fullPage: true });
    await testInfo.attach(label, { path, contentType: "image/png" });
  }
  async function findEvent() {
    await page.getByLabel("Event name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    return page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  }
  try {
    await pool.query(`INSERT INTO events(id,event_code,name,venue,category,starts_at,ticket_price_minor,seats_available)
      VALUES ($1,$2,$3,'Garden Terrace','concert',clock_timestamp()+interval '5 days',25000,5)`,
      [id, "BROWSER-" + id.toUpperCase(), name]);
    await page.goto("/");
    await page.getByRole("button", { name: "New here? Create an account" }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(randomUUID());
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Upcoming events" })).toBeVisible();

    let card = await findEvent();
    await expect(card).toContainText("5 seats left");
    await card.getByLabel("Tickets", { exact: true }).fill("2");
    await capture("01-discover");
    await card.getByRole("button", { name: "Book · ₹500", exact: true }).click();
    const ticket = page.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
    await expect(ticket).toContainText("confirmed");
    await expect(ticket).toContainText("₹500 total");
    await capture("02-confirmed");

    await page.getByRole("button", { name: "Discover", exact: true }).click();
    card = await findEvent();
    await expect(card).toContainText("3 seats left");
    await page.getByRole("button", { name: "My Bookings", exact: true }).click();
    await ticket.getByRole("button", { name: "Cancel booking" }).click();
    await ticket.getByRole("button", { name: "Yes, cancel" }).click();
    await expect(ticket).toContainText("cancelled");
    await expect(ticket.getByRole("button", { name: "Cancel booking" })).toHaveCount(0);
    await capture("03-cancelled");
    await page.getByRole("button", { name: "Discover", exact: true }).click();
    await expect(await findEvent()).toContainText("5 seats left");
  } finally {
    try {
      await pool.query("DELETE FROM bookings WHERE event_id=$1", [id]);
      await pool.query("DELETE FROM events WHERE id=$1", [id]);
      await pool.query("DELETE FROM users WHERE email=$1", [email]);
    } finally { await pool.end(); }
  }
});
