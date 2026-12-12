import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import "./portal.css";
import "./concert.css";

import { Recovery } from "./Recovery.jsx";
import { Scene } from "./ConcertScene.jsx";
import { StaffSignup, StaffInvite } from "./StaffAccounts.jsx";

function roleOf(token) {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part)).role;
  } catch {
    return null;
  }
}

function StaffLogin({ onLogin }) {
  const [screen, setScreen] = useState("login");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function back(message) {
    setNotice(message);
    setError("");
    setScreen("login");
  }

  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await request("/auth/login", { body });
      if (roleOf(result.accessToken) !== "admin") {
        setError("This workspace requires an administrator account.");
        return;
      }
      onLogin(result.accessToken);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <Scene />
      {screen === "reset" ? (
        <Recovery back={back} />
      ) : screen === "signup" ? (
        <StaffSignup back={back} />
      ) : (
        <section className="auth-panel">
          <span className="staff-kicker">Organiser Console</span>
          <h1>Admin sign-in</h1>
          {notice && (
            <p role="status" className="notice">
              {notice}
            </p>
          )}
          <p>Manage event schedules, ticket prices and available seats.</p>
          <form onSubmit={submit} className="grid gap-4">
            <label>
              Email
              <input type="email" name="email" autoComplete="username" required />
            </label>
            <label>
              Password
              <input type="password" name="password" autoComplete="current-password" required />
            </label>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy}>{busy ? "Signing in…" : "Sign in to admin"}</button>
          </form>
          <div className="auth-actions">
            <button
              type="button"
              className="plain"
              onClick={() => {
                setScreen("reset");
                setError("");
              }}
            >
              Forgot password?
            </button>
            <button
              type="button"
              className="plain"
              onClick={() => {
                setScreen("signup");
                setError("");
              }}
            >
              Create admin account
            </button>
          </div>
          <a
            className="staff-switch-link"
            href="/"
            target="_blank"
            rel="noopener noreferrer"
          >
            Customer sign-in
          </a>
        </section>
      )}
    </div>
  );
}

export function Portal({ SignIn, Admin, Customer }) {
  const [token, setToken] = useState("");
  const [staff, setStaff] = useState(() => /^\/admin(?:\/|$)/.test(window.location.pathname));

  useEffect(() => {
    document.title = staff ? "Ticket Desk · Admin Console" : "Ticket Desk · Live Events";
  }, [staff]);

  useEffect(() => {
    const onPop = () => setStaff(/^\/admin(?:\/|$)/.test(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function loginCustomer(accessToken) {
    // Customer portal always stays in customer view so customer sign-in never switches into admin.
    window.history.replaceState(null, "", "/events");
    setStaff(false);
    setToken(accessToken);
  }

  function loginStaff(accessToken) {
    window.history.replaceState(null, "", "/admin");
    setStaff(true);
    setToken(accessToken);
  }

  function logout() {
    setToken("");
    window.history.replaceState(null, "", staff ? "/admin" : "/");
  }

  if (staff) {
    return (
      <main className="staff-workspace">
        <header className="app-header staff-header">
          <strong className="brand">
            Ticket Desk <span>/ Admin</span>
          </strong>
          <div className="header-actions">
            {token ? (
              <button className="plain" onClick={logout}>
                Sign out
              </button>
            ) : (
              <a className="header-link" href="/" target="_blank" rel="noopener noreferrer">
                Customer sign-in
              </a>
            )}
          </div>
        </header>
        {token ? (
          <>
            <StaffInvite token={token} onExpired={logout} />
            <Admin token={token} onExpired={logout} />
          </>
        ) : (
          <StaffLogin onLogin={loginStaff} />
        )}
      </main>
    );
  }

  return (
    <main className="customer-workspace">
      <header className="app-header">
        <strong className="brand">
          Ticket Desk<span>.</span>
        </strong>
        <div className="header-actions">
          {token ? (
            <button className="plain" onClick={logout}>
              Sign out
            </button>
          ) : (
            <a className="header-link" href="/admin" target="_blank" rel="noopener noreferrer">
              Admin sign-in
            </a>
          )}
        </div>
      </header>
      {token ? <Customer token={token} onExpired={logout} /> : <SignIn onLogin={loginCustomer} />}
    </main>
  );
}
