// A local demonstration must never grant a reusable live phone verification.
export function cancellationDelivery(env: NodeJS.ProcessEnv) {
  if (env.ALLOW_DEMO_OTP === "1" && env.OTP_MODE !== "live") {
    return "demo";
  }
  if (env.OTP_MODE === "local") {
    const db = new URL(env.DATABASE_URL ?? "file:///missing");
    if (env.NODE_ENV === "production" || !["localhost","127.0.0.1","[::1]"].includes(db.hostname)
        || !["/tickets_demo","/tickets_test"].includes(db.pathname)) {
      throw new Error("Local OTP mode requires a local tickets_demo or tickets_test database and a development server.");
    }
    return "demo";
  }
  if (env.OTP_MODE && env.OTP_MODE !== "live") throw new Error("Use OTP_MODE=local or OTP_MODE=live.");
  return "sms";
}
export function cancellationScope(mode: "sms"|"demo", id: string) {
  return (mode === "demo" ? "demo-cancel:" : "sms-cancel:") + id;
}

export function checkSmsSettings(env: NodeJS.ProcessEnv) {
  if (env.OTP_MODE === "live") {
    const missing = ["TWILIO_ACCOUNT_SID","TWILIO_AUTH_TOKEN","TWILIO_FROM"].filter(name => !env[name]?.trim());
    if (missing.length) throw new Error("Live cancellation SMS requires " + missing.join(", "));
  }
}
