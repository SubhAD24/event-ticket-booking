import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDeliver } from "../apps/api/src/verification/delivery.ts";

const sampleSms = {
  channel: "sms" as const,
  to: "+919876543210",
  code: "482910",
  id: "challenge-123",
  quantity: 2,
};

test("local mode writes OTP code to outbox without calling network", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ticket-outbox-"));
  try {
    let called = false;
    const send = createDeliver(
      { OTP_MODE: "local", NODE_ENV: "development" },
      async () => {
        called = true;
        return new Response("{}", { status: 200 });
      },
      dir
    );
    await send(sampleSms);
    assert.equal(called, false);
    assert.equal(await readFile(join(dir, "challenge-123.txt"), "utf8"), "482910");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("live mode defaults to free Textbelt SMS when no provider credentials are set", async () => {
  let seenUrl = "";
  let seenBody: Record<string, unknown> | null = null;
  const send = createDeliver({ OTP_MODE: "live" }, async (url, init) => {
    seenUrl = String(url);
    seenBody = JSON.parse(String(init?.body ?? "{}"));
    return new Response(JSON.stringify({ success: true, textId: "1" }), { status: 200 });
  });
  await send(sampleSms);
  assert.equal(seenUrl, "https://textbelt.com/text");
  assert.equal(seenBody?.phone, "+919876543210");
  assert.equal(seenBody?.key, "textbelt");
  assert.match(String(seenBody?.message), /482910/);
});

test("Textbelt rejection (success: false) throws delivery error", async () => {
  const send = createDeliver({ OTP_MODE: "live", SMS_PROVIDER: "textbelt" }, async () => {
    return new Response(JSON.stringify({ success: false, error: "Only one test text message is allowed per day" }), {
      status: 200,
    });
  });
  await assert.rejects(() => send(sampleSms), /Message delivery unavailable/);
});

test("ntfy topic sends SMS OTP push notification to ntfy.sh", async () => {
  let seenUrl = "";
  let seenText = "";
  const send = createDeliver({ OTP_MODE: "live", NTFY_TOPIC: "my-secret-ticket-topic" }, async (url, init) => {
    seenUrl = String(url);
    seenText = String(init?.body ?? "");
    return new Response("{}", { status: 200 });
  });
  await send(sampleSms);
  assert.equal(seenUrl, "https://ntfy.sh/my-secret-ticket-topic");
  assert.match(seenText, /482910/);
});

test("webhook URL sends JSON payload for local phone SMS gateways", async () => {
  let seenUrl = "";
  let seenPayload: Record<string, unknown> | null = null;
  const send = createDeliver({ OTP_MODE: "live", SMS_WEBHOOK_URL: "http://192.168.1.50:8082/send" }, async (url, init) => {
    seenUrl = String(url);
    seenPayload = JSON.parse(String(init?.body ?? "{}"));
    return new Response("{}", { status: 200 });
  });
  await send(sampleSms);
  assert.equal(seenUrl, "http://192.168.1.50:8082/send");
  assert.equal(seenPayload?.to, "+919876543210");
  assert.equal(seenPayload?.code, "482910");
});

test("Twilio credentials select Twilio SMS API", async () => {
  let seenUrl = "";
  const send = createDeliver(
    {
      OTP_MODE: "live",
      TWILIO_ACCOUNT_SID: "AC123",
      TWILIO_AUTH_TOKEN: "secret",
      TWILIO_FROM: "+15550001111",
    },
    async (url) => {
      seenUrl = String(url);
      return new Response("{}", { status: 201 });
    }
  );
  await send(sampleSms);
  assert.equal(seenUrl, "https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json");
});
