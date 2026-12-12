import React, { useEffect, useState } from "react";
import { request } from "./api.js";

export function StaffSignup({ back }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    request("/auth/admin-registration-mode", { signal: ctrl.signal })
      .then((result) => {
        if (!ctrl.signal.aborted) setMode(result.mode);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err.message);
      });
    return () => ctrl.abort();
  }, []);

  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      await request("/auth/admin-register", { body });
      back("Admin account created. Sign in with your new password.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-panel">
      <span className="staff-kicker">Organiser Onboarding</span>
      <h1>Create admin account</h1>
      <p>
        {mode === "reviewer"
          ? "Create a local reviewer account to manage demo events."
          : mode === "invitation"
            ? "Use the email and one-time code from your administrator."
            : "Loading signup settings…"}
      </p>
      <form onSubmit={submit} className="grid gap-4">
        <label>
          {mode === "reviewer" ? "Email" : "Invited email"}
          <input name="email" type="email" autoComplete="email" required />
        </label>
        {mode === "invitation" && (
          <label>
            Invitation code
            <input name="invitation" autoComplete="off" required />
          </label>
        )}
        <label>
          New password (12–128 characters)
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy || !mode}>Create account</button>
      </form>
      <div className="auth-actions">
        <button type="button" className="plain" onClick={() => back("")}>
          Back to admin sign-in
        </button>
      </div>
    </section>
  );
}

export function StaffInvite({ token, onExpired }) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const email = new FormData(e.currentTarget).get("email");
    setError("");
    setBusy(true);
    setResult(null);
    try {
      setResult(await request("/auth/admin-invitations", { token, body: { email } }));
    } catch (err) {
      if (err.status === 401) onExpired();
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="staff-invite-bar">
        <button className="plain" onClick={() => setOpen(true)}>
          Invite administrator
        </button>
      </div>
    );
  }

  return (
    <section className="staff-invite-panel">
      <h2>Invite administrator</h2>
      <form onSubmit={submit} className="staff-invite-form">
        <label>
          New administrator’s email
          <input name="email" type="email" required />
        </label>
        <button disabled={busy}>Generate invitation</button>
        <button
          type="button"
          className="plain"
          disabled={busy}
          onClick={() => {
            setOpen(false);
            setResult(null);
            setError("");
          }}
        >
          Close invitation
        </button>
      </form>
      {result && (
        <p role="status" className="invite-code-box">
          Share this code privately with {result.email}. It expires in 24 hours.{" "}
          <code>{result.invitation}</code>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

