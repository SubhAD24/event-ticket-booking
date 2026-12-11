import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { request } from "./api.js";
import { Customer } from "./Customer.jsx";
import "./styles.css";

function SignIn({ onLogin }) {
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try {
      if (creating) {
        await request("/auth/register", { body });
        setCreating(false);
      }
      const result = await request("/auth/login", { body });
      onLogin(result.accessToken);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }
  return <div className="auth-layout">
    <div className="art" aria-hidden="true"><div className="orb"></div><div className="stage"></div></div>
    <section className="auth-panel"><h1>{creating ? "Create your account" : "Welcome back."}</h1>
      <p>Sign in to discover events and manage your tickets.</p>
      <form onSubmit={submit} className="grid gap-4">
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete={creating ? "new-password" : "current-password"} minLength={creating ? 12 : 1} maxLength="128" required /></label>
        {creating && <small>Use at least 12 characters.</small>}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{busy ? "Please wait…" : creating ? "Create account" : "Sign in"}</button>
      </form>
      <button className="plain" disabled={busy} onClick={() => {setCreating(!creating); setError("");}}>{creating ? "Already registered? Sign in" : "New here? Create an account"}</button>
    </section></div>;
}
function App() {
  const [token, setToken] = useState("");
  return <main><header><strong>Ticket Desk<span>.</span></strong>{token && <button className="plain" onClick={() => setToken("")}>Sign out</button>}</header>
    {token ? <Customer token={token} onExpired={() => setToken("")}/> : <SignIn onLogin={setToken}/>}</main>;
}
createRoot(document.getElementById("root")).render(<App/>);
