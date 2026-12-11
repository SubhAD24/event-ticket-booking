import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { request } from "./api.js";
import { Admin } from "./Admin.jsx";
import { Customer } from "./Customer.jsx";
import "./styles.css";

import { Recovery } from "./Recovery.jsx";
import { Scene } from "./Scene.jsx";

function SignIn({ onLogin }) {
  const [recover, setRecover] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (creating) {
        await request("/auth/register", { body });
        setCreating(false);
      }
      const result = await request("/auth/login", { body });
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
      {recover ? (
        <Recovery
          back={(message) => {
            setRecover(false);
            setError(message);
          }}
        />
      ) : (
        <section className="auth-panel">
          <h1>{creating ? "Create your account" : "Welcome back."}</h1>
          <p>Sign in to discover events and manage your tickets.</p>
          <form onSubmit={submit} className="grid gap-4">
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={creating ? "new-password" : "current-password"}
                minLength={creating ? 12 : 1}
                maxLength="128"
                required
              />
            </label>
            {creating && <small>Use at least 12 characters.</small>}
            {error && <p role="alert">{error}</p>}
            <button disabled={busy}>
              {busy ? "Please wait…" : creating ? "Create account" : "Sign in"}
            </button>
          </form>
          <div className="auth-actions">
            {!creating && (
              <button
                type="button"
                className="plain"
                onClick={() => {
                  setRecover(true);
                  setError("");
                }}
              >
                Forgot password?
              </button>
            )}
            <button
              type="button"
              className="plain"
              disabled={busy}
              onClick={() => {
                setCreating(!creating);
                setError("");
              }}
            >
              {creating ? "Already registered? Sign in" : "New here? Create an account"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

function App() {
  const [token, setToken] = useState("");
  const [manage, setManage] = useState(false);
  const logout = () => {
    setToken("");
    setManage(false);
  };
  // The claim controls navigation. API middleware authorises every admin mutation.
  const isAdmin =
    token &&
    JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role === "admin";

  return (
    <>
      <Scene backdrop />
      <main>
        <header className="app-header">
          <strong className="brand">
            Ticket Desk<span>.</span>
          </strong>
          <div className="header-actions">
            {isAdmin && (
              <button className="plain" onClick={() => setManage(!manage)}>
                {manage ? "Customer view" : "Manage events"}
              </button>
            )}
            {token && (
              <button className="plain" onClick={logout}>
                Sign out
              </button>
            )}
          </div>
        </header>
        {!token ? (
          <SignIn onLogin={setToken} />
        ) : manage && isAdmin ? (
          <Admin token={token} onExpired={logout} />
        ) : (
          <Customer token={token} onExpired={logout} />
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
