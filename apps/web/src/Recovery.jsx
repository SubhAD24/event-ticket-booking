import React, { useState } from "react";
import { request } from "./api.js";

export function Recovery({ back }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setMessage("");
    try {
      if (sent) {
        await request("/auth/reset-password", { body: { email, ...fields } });
        back("Password updated. Sign in with your new password.");
      } else {
        const result = await request("/auth/forgot-password", { body: { email } });
        setSent(true);
        setMessage(result.message);
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-panel">
      <h1>Reset password</h1>
      <p>Enter your registered email to receive a six-digit verification code.</p>
      <form onSubmit={submit} className="grid gap-4">
        <label>
          Email
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            disabled={sent}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        {sent && (
          <>
            <label>
              Email code
              <input
                name="code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                autoComplete="one-time-code"
                required
              />
            </label>
            <label>
              New password
              <input
                type="password"
                name="password"
                minLength="12"
                maxLength="128"
                autoComplete="new-password"
                required
              />
            </label>
          </>
        )}
        <button disabled={busy}>{sent ? "Update password" : "Send reset code"}</button>
      </form>
      {message && <p role="status">{message}</p>}
      <div className="auth-actions">
        {sent && (
          <button
            type="button"
            className="plain"
            onClick={() => {
              setSent(false);
              setMessage("");
            }}
          >
            Request another code
          </button>
        )}
        <button type="button" className="plain" onClick={() => back("")}>
          Back to sign in
        </button>
      </div>
    </section>
  );
}
