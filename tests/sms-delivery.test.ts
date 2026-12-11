import { test } from "node:test";
import assert from "node:assert/strict";
import { cancellationDelivery,cancellationScope,checkSmsSettings } from "../apps/api/src/verification/cancellationDelivery.ts";
import { deliver } from "../apps/api/src/verification/delivery.ts";

test("inline demo codes are restricted to a local demo database and a separate proof scope",()=>{
  const config={OTP_MODE:"local",DATABASE_URL:"postgresql://localhost/tickets_test"};
  assert.equal(cancellationDelivery(config),"demo");
  assert.throws(()=>cancellationDelivery({...config,NODE_ENV:"production"}));
  assert.throws(()=>cancellationDelivery({...config,DATABASE_URL:"postgresql://example.org/tickets_test"}));
  assert.notEqual(cancellationScope("demo","123"),cancellationScope("sms","123"));
  assert.throws(()=>checkSmsSettings({OTP_MODE:"live"}),/TWILIO_ACCOUNT_SID/);
});

test("live SMS submits the selected quantity and destination to Twilio, and propagates a rejected send",async t=>{
  const settings={OTP_MODE:"live",TWILIO_ACCOUNT_SID:"ACtest",TWILIO_AUTH_TOKEN:"test-token",TWILIO_FROM:"+12025550101"};
  const original=Object.fromEntries(Object.keys(settings).map(k=>[k,process.env[k]]));
  Object.assign(process.env,settings);
  t.after(()=>{for(const [key,value] of Object.entries(original)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
  let status=201;
  t.mock.method(globalThis,"fetch",async (url:string,options:RequestInit)=>{
    assert.equal(String(url),"https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    const fields=options.body as URLSearchParams;
    assert.equal(fields.get("To"),"+12025550102");
    assert.match(fields.get("Body")??"",/123456 authorises cancellation of 2/);
    return new Response("{}",{status});
  });
  const message={channel:"sms" as const,to:"+12025550102",quantity:2,id:"test",code:"123456"};
  await deliver(message);
  status=429;
  await assert.rejects(deliver(message),/delivery unavailable/i);
});
