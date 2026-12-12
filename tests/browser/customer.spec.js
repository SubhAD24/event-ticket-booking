import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdir,readFile,unlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

test("a customer books two tickets and cancels, restoring availability", async ({ page }, testInfo) => {
  const database = new URL(process.env.TEST_DATABASE_URL || "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test");
  if (!["localhost", "127.0.0.1"].includes(database.hostname) || database.pathname !== "/tickets_test") {
    throw new Error("Use the local tickets_test database for the browser test.");
  }
  const pool = new pg.Pool({ connectionString: database.href, connectionTimeoutMillis: 5000 });
  const id = randomUUID();
  const password=randomUUID();
  const email = "browser-" + id + "@example.test";
  const name = "Live at the Garden · " + id.slice(0, 8);
  const screens = new URL("../../docs/prism-screens/", import.meta.url);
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
    await capture("00-entry");
    await page.getByRole("button", { name: "New here? Create an account" }).click();
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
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
    const historyResponse=page.waitForResponse(r=>r.url().endsWith("/api/bookings/me"));
    await page.getByRole("button", { name: "My Bookings", exact: true }).click();
    const settings = await (await historyResponse).json();
    expect(settings.localDelivery).toBe(true);
    await ticket.getByRole("button", { name: "Cancel booking" }).click();
    if (settings.verifiedCancellation) {
      const picker=ticket.getByLabel("Tickets to cancel");
      await expect(picker).toHaveValue("1");
      await picker.selectOption("1");
      await ticket.getByLabel("Current password").fill(password);
      await ticket.getByRole("button",{name:"Get demo code"}).click();
      await ticket.getByLabel("Demo code",{exact:true}).fill(await ticket.getByTestId("demo-code").innerText());
      await ticket.getByRole("button",{name:"Confirm cancellation"}).click();
      await expect(ticket).toContainText("1 valid");
      await ticket.getByRole("button",{name:"Cancel booking"}).click();
      await ticket.getByRole("button",{name:"Cancel all remaining tickets"}).click();
    }
    if (!settings.verifiedCancellation) {
      await expect(ticket.getByRole("button",{name:"Choose quantity with verification"})).toHaveCount(0);
      const token = await page.evaluate(()=>localStorage.getItem("ticketdesk.customer.token"));
      const blocked = await page.request.post("/api/bookings/"+settings.items[0].id+"/cancel-code", {
        headers:{authorization:"Bearer "+token}, data:{quantity:1}
      });
      expect(blocked.status()).toBe(404);
    }
    await ticket.getByRole("button",{name:"Confirm cancellation"}).click();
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

test("a mobile customer recovers an account and signs in with the new password",async({page})=>{
  const url=new URL(process.env.TEST_DATABASE_URL||"");
  if(!["localhost","127.0.0.1"].includes(url.hostname)||url.pathname!=="/tickets_test"||process.env.OTP_MODE!=="local"){
    throw new Error("Run the browser suite with OTP_MODE=local and the local tickets_test database.");
  }
  const pool=new pg.Pool({connectionString:url.href});
  const email=randomUUID()+"@example.test",password=randomUUID(),replacement=randomUUID();
  try{
    await page.setViewportSize({width:390,height:844});
    await page.goto("/");
    const signup=await page.request.post("/api/auth/register",{data:{email,password}});
    expect(signup.status()).toBe(201);
    await page.getByRole("button",{name:"Forgot password?"}).click();
    await page.getByLabel("Email",{exact:true}).fill(email);
    await page.getByRole("button",{name:"Send reset code"}).click();
    const code=page.getByLabel("Email code");
    await expect(code).toBeVisible();
    const result=await pool.query("SELECT c.id FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$1 AND c.scope='reset'",[email]);
    const file=new URL("../../.ticket-outbox/"+result.rows[0].id+".txt",import.meta.url);
    await expect.poll(async()=>readFile(file,"utf8").catch(()=>"")).toMatch(/^\d{6}$/);
    await code.fill(await readFile(file,"utf8"));await unlink(file);
    await page.getByLabel("New password").fill(replacement);
    await page.getByRole("button",{name:"Update password"}).click();
    await page.getByLabel("Email",{exact:true}).fill(email);
    await page.getByLabel("Password",{exact:true}).fill(replacement);
    await page.getByRole("button",{name:"Sign in",exact:true}).click();
    await expect(page.getByRole("heading",{name:"Upcoming events"})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{await pool.query("DELETE FROM users WHERE email=$1",[email]);await pool.end();}
});
