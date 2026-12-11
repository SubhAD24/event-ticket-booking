import { test } from "node:test";
import assert from "node:assert/strict";
import { cancellationDelivery,cancellationScope,checkSmsSettings } from "../apps/api/src/verification/cancellationDelivery.ts";
import { createDeliver } from "../apps/api/src/verification/delivery.ts";

test("inline demo codes are restricted to a local demo database and a separate proof scope",()=>{
  const config={OTP_MODE:"local",DATABASE_URL:"postgresql://localhost/tickets_test"};
  assert.equal(cancellationDelivery(config),"demo");
  assert.throws(()=>cancellationDelivery({...config,NODE_ENV:"production"}));
  assert.throws(()=>cancellationDelivery({...config,DATABASE_URL:"postgresql://example.org/tickets_test"}));
  assert.notEqual(cancellationScope("demo","123"),cancellationScope("sms","123"));
  assert.throws(()=>checkSmsSettings({OTP_MODE:"live"}),/TWILIO_ACCOUNT_SID/);
});

test("live SMS submits the selected quantity and destination to Twilio, and propagates a rejected send", async () => {
  const settings = {
    OTP_MODE: "live",
    SMS_PROVIDER: "twilio",
    TWILIO_ACCOUNT_SID: "ACtest",
    TWILIO_AUTH_TOKEN: "test-token",
    TWILIO_FROM: "+12025550101",
  };
  const message = { channel: "sms" as const, to: "+12025550102", quantity: 2, id: "test", code: "123456" };
  let status = 201;
  let calls = 0;
  const send = createDeliver(settings, async (url, init) => {
    calls++;
    assert.equal(String(url), "https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json");
    assert.equal(init?.method, "POST");
    const fields = init?.body;
    assert.ok(fields instanceof URLSearchParams);
    assert.equal(fields.get("To"), message.to);
    assert.equal(fields.get("From"), settings.TWILIO_FROM);
    assert.match(fields.get("Body") ?? "", /123456 authorises cancellation of 2/);
    return new Response("{}", { status });
  });

  await send(message);
  assert.equal(calls, 1);
  status = 429;
  await assert.rejects(send(message), /Message delivery unavailable/);
  assert.equal(calls, 2);
});
