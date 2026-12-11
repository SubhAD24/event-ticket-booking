import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type Message = { channel: "sms" | "email"; to: string; code: string; id: string; quantity: number };
export type Delivery = (message: Message) => Promise<void>;
type FetchFn = typeof fetch;
type Env = Record<string, string | undefined>;

function resolveSmsProvider(env: Env): "twilio" | "ntfy" | "webhook" | "textbelt" {
  const explicit = env.SMS_PROVIDER?.toLowerCase();
  if (explicit === "twilio" || explicit === "ntfy" || explicit === "webhook" || explicit === "textbelt") {
    return explicit;
  }
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM) return "twilio";
  if (env.NTFY_TOPIC) return "ntfy";
  if (env.SMS_WEBHOOK_URL) return "webhook";
  return "textbelt";
}

async function sendSms(env: Env, fetchFn: FetchFn, msg: Message, text: string): Promise<void> {
  const provider = resolveSmsProvider(env);
  const signal = AbortSignal.timeout(10000);

  if (provider === "twilio") {
    const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM: from } = env;
    if (!sid || !token || !from) throw new Error("SMS delivery unavailable");
    const response = await fetchFn(
      "https://api.twilio.com/2010-04-01/Accounts/" + encodeURIComponent(sid) + "/Messages.json",
      {
        method: "POST",
        headers: { Authorization: "Basic " + Buffer.from(sid + ":" + token).toString("base64") },
        body: new URLSearchParams({ To: msg.to, From: from, Body: text }),
        signal,
      }
    );
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }

  if (provider === "ntfy") {
    const topic = env.NTFY_TOPIC?.trim();
    if (!topic) throw new Error("SMS delivery unavailable");
    const base = (env.NTFY_URL || "https://ntfy.sh").replace(/\/+$/, "");
    const response = await fetchFn(`${base}/${encodeURIComponent(topic)}`, {
      method: "POST",
      headers: { Title: "Ticket Desk Verification", Priority: "high" },
      body: `${text} (for ${msg.to})`,
      signal,
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }

  if (provider === "webhook") {
    const webhookUrl = env.SMS_WEBHOOK_URL?.trim();
    if (!webhookUrl) throw new Error("SMS delivery unavailable");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (env.SMS_WEBHOOK_TOKEN) headers.Authorization = "Bearer " + env.SMS_WEBHOOK_TOKEN;
    const response = await fetchFn(webhookUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({ to: msg.to, message: text, code: msg.code, quantity: msg.quantity, channel: msg.channel }),
      signal,
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
    return;
  }

  // Zero-credential free fallback via Textbelt (1 free test SMS/day per IP, or paid key via TEXTBELT_KEY).
  const response = await fetchFn("https://textbelt.com/text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ phone: msg.to, message: text, key: env.TEXTBELT_KEY || "textbelt" }),
    signal,
  });
  if (!response.ok) throw new Error("Message delivery unavailable");
  const result = (await response.json().catch(() => ({}))) as { success?: boolean };
  if (!result.success) throw new Error("Message delivery unavailable");
}

/** Creates an OTP delivery handler supporting local outbox mode and free/live SMS providers. */
export function createDeliver(
  env: Env = process.env,
  fetchFn: FetchFn = fetch,
  outboxDir = ".ticket-outbox"
): Delivery {
  return async (msg) => {
    const { channel, to, code, id, quantity } = msg;
    const text =
      channel === "sms"
        ? `Ticket Desk: ${code} authorises cancellation of ${quantity} ticket(s). Expires in 10 minutes.`
        : `Your Ticket Desk password reset code is ${code}. It expires in 10 minutes.`;

    if (env.OTP_MODE === "local" && env.NODE_ENV !== "production") {
      await mkdir(outboxDir, { recursive: true, mode: 0o700 });
      await writeFile(join(outboxDir, id + ".txt"), code, { mode: 0o600 });
      return;
    }

    if (channel === "sms") {
      await sendSms(env, fetchFn, msg, text);
      return;
    }

    const { RESEND_API_KEY: key, RESET_FROM_EMAIL: from } = env;
    if (!key || !from) throw new Error("Email delivery unavailable");
    const response = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: "Reset your Ticket Desk password", text }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error("Message delivery unavailable");
  };
}

export const deliver: Delivery = createDeliver();
