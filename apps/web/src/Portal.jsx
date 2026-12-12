import { AdminEntrance } from "./entrance/AdminEntrance.jsx";
import { Backstage } from "./backstage/Backstage.jsx";
import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import "./portal.css";
import "./concert.css";

import { Recovery } from "./Recovery.jsx";
import { Scene } from "./ConcertScene.jsx";
import { StaffSignup, StaffInvite } from "./StaffAccounts.jsx";

function parseToken(token) {
  try {
    const rawPart = token.split(".")[1];
    if (!rawPart) return null;
    const b64 = rawPart.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function roleOf(token) {
  return parseToken(token)?.role ?? null;
}

function storageKey(isStaff) {
  return isStaff ? "ticketdesk.admin.token" : "ticketdesk.customer.token";
}

function readStoredToken(isStaff) {
  try {
    const raw = window.localStorage.getItem(storageKey(isStaff));
    if (!raw) return "";
    const payload = parseToken(raw);
    if (!payload) return isStaff ? "" : raw;
    if (typeof payload.exp === "number" && payload.exp * 1000 <= Date.now()) {
      window.localStorage.removeItem(storageKey(isStaff));
      return "";
    }
    if (isStaff && payload.role !== "admin") {
      return "";
    }
    return raw;
  } catch {
    return "";
  }
}

function writeStoredToken(isStaff, value) {
  try {
    if (value) window.localStorage.setItem(storageKey(isStaff), value);
    else window.localStorage.removeItem(storageKey(isStaff));
  } catch {
    // Ignore storage quota or privacy-mode errors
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
  const [staff, setStaff] = useState(() => /^\/admin(?:\/|$)/.test(window.location.pathname));
  const [token, setToken] = useState(() =>
    readStoredToken(/^\/admin(?:\/|$)/.test(window.location.pathname))
  );

  useEffect(() => {
    document.title = staff ? "Ticket Desk · Admin Console" : "Ticket Desk · Live Events";
  }, [staff]);

  useEffect(() => {
    const onPop = () => {
      const nextStaff = /^\/admin(?:\/|$)/.test(window.location.pathname);
      setStaff(nextStaff);
      setToken(readStoredToken(nextStaff));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  function loginCustomer(accessToken) {
    // Customer portal always stays in customer view so customer sign-in never switches into admin.
    window.history.replaceState(null, "", "/events");
    writeStoredToken(false, accessToken);
    setStaff(false);
    setToken(accessToken);
  }

  function loginStaff(accessToken) {
    window.history.replaceState(null, "", "/admin");
    writeStoredToken(true, accessToken);
    setStaff(true);
    setToken(accessToken);
  }

  function logout() {
    writeStoredToken(staff, "");
    try {
      if (!staff) window.sessionStorage.removeItem("ticketdesk.customer.view");
    } catch {
      // Ignore storage errors
    }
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
          <Backstage team={<StaffInvite token={token} onExpired={logout} />}><Admin token={token} onExpired={logout} /></Backstage>
        ) : (
          <AdminEntrance><StaffLogin onLogin={loginStaff} /></AdminEntrance>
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
