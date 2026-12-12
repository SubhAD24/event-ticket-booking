import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {readFile,unlink} from "node:fs/promises";
test("customer credentials cannot enter admin, staff can manage events",async({page,request})=>{
  if(process.env.OTP_MODE!=="local") throw Error("Use local OTP mode for this browser check.");
  const db=new URL(process.env.TEST_DATABASE_URL || "file:///missing");
  if(!["127.0.0.1","localhost"].includes(db.hostname) || db.pathname!=="/tickets_test"){
    throw new Error("Run this test against the local tickets_test database.");
  }
  const pool=new pg.Pool({connectionString:db.href});
  const email=randomUUID()+"@example.test", password=randomUUID();
  const invited=randomUUID()+"@example.test";
  try{
    expect((await request.post("/api/auth/register",{data:{email,password}})).status()).toBe(201);
    await page.goto("/admin");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button",{name:"Sign in to admin"}).click();
    await expect(page.getByRole("alert")).toContainText("administrator account");
    const token=(await (await request.post("/api/auth/login",{data:{email,password}})).json()).accessToken;
    expect((await request.post("/api/events",{headers:{Authorization:"Bearer "+token},data:{}})).status()).toBe(403);
    expect((await request.post("/api/auth/admin-invitations",{headers:{Authorization:"Bearer "+token},data:{email:invited}})).status()).toBe(403);
    const reviewer=(await (await request.get("/api/auth/admin-registration-mode")).json()).mode==="reviewer";
    let invitation;
    if(!reviewer){
      await pool.query("UPDATE users SET role='admin' WHERE email=$1",[email]);
      await page.getByRole("button",{name:"Sign in to admin"}).click();
      await expect(page.getByRole("heading",{name:"Manage events"})).toBeVisible();
      await expect(page.getByRole("button",{name:"My Bookings"})).toHaveCount(0);
      await page.getByRole("button",{name:"Create event"}).click();
      await expect(page.getByLabel("Event code")).toBeVisible();
      await page.getByRole("button",{name:"Invite administrator"}).click();
      await page.getByLabel("New administrator’s email").fill(invited);
      await page.getByRole("button",{name:"Generate invitation"}).click();
      invitation=await page.locator("[role=status] code").innerText();
      await page.getByRole("button",{name:"Sign out"}).click();
    }
    await page.getByRole("button",{name:"Create admin account"}).click();
    if(reviewer){
      await page.getByLabel("Email",{exact:true}).fill(invited);
      await expect(page.getByLabel("Invitation code")).toHaveCount(0);
      expect((await request.post("/api/auth/admin-register",{data:{email,password}})).status()).toBe(409);
    }else{
      expect((await request.post("/api/auth/admin-register",{data:{email:invited,password}})).status()).toBe(400);
      await page.getByLabel("Invited email").fill(invited);
      await page.getByLabel("Invitation code").fill(invitation);
    }
    await page.getByLabel("New password").fill(password);
    await page.getByRole("button",{name:"Create account",exact:true}).click();
    await expect(page.getByRole("status")).toContainText("Admin account created");
    expect((await request.post("/api/auth/admin-register",{data:{email:invited,password,invitation}})).status()).toBe(reviewer ? 409 : 400);
    await page.getByRole("button",{name:"Forgot password?"}).click();
    await page.getByLabel("Email",{exact:true}).fill(invited);
    await page.getByRole("button",{name:"Send reset code"}).click();
    await expect(page.getByLabel("Email code")).toBeVisible();
    const recovery=await pool.query("SELECT c.id FROM verification_codes c JOIN users u ON u.id=c.user_id WHERE u.email=$1 AND c.scope='reset'",[invited]);
    const file=new URL("../../.ticket-outbox/"+recovery.rows[0].id+".txt",import.meta.url);
    await expect.poll(()=>readFile(file,"utf8").catch(()=>"")).toMatch(/^\d{6}$/);
    await page.getByLabel("Email code").fill(await readFile(file,"utf8"));await unlink(file);
    const replacement=randomUUID();
    await page.getByLabel("New password").fill(replacement);
    await page.getByRole("button",{name:"Update password"}).click();
    await page.getByLabel("Email",{exact:true}).fill(invited);
    await page.getByLabel("Password",{exact:true}).fill(replacement);
    await page.getByRole("button",{name:"Sign in to admin"}).click();
    await expect(page.getByRole("heading",{name:"Manage events"})).toBeVisible();
  }finally{await pool.query("DELETE FROM users WHERE email=ANY($1::text[])",[[email,invited]]);await pool.end();}
});
