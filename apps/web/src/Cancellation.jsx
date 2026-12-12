import React, { useState } from "react";
import { request } from "./api.js";

export function Cancellation({ item, token, complete, onExpired, localDemo, verifiedCancellation }) {
  const [verified,setVerified] = useState(false);
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [challenge, setChallenge] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const base = "/bookings/" + item.id + "/cancel";

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      if (!verified) {
        const { booking } = await request(base, {token, method:"POST", body:{}});
        complete(booking.cancelledNow + " ticket(s) cancelled.");
      } else if (challenge) {
        const { booking } = await request(base, {
          token,
          body: { challengeId: challenge.challengeId, code: fields.code },
        });
        complete(
          booking.cancelledNow +
            " ticket(s) cancelled. " +
            booking.remainingTickets +
            " still valid."
        );
      } else {
        setChallenge(
          await request(base + "-code", {
            token,
            body: { ...fields, quantity: Number(quantity) },
          })
        );
      }
    } catch (err) {
      if (err.status === 401) onExpired();
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="plain cancel-trigger" onClick={() => {setVerified(Boolean(verifiedCancellation)); setQuantity(1); setError(""); setOpen(true);}}>
        Cancel booking
      </button>
    );
  }
  if (!Number.isInteger(item.remainingTickets)) {
    return (
      <p role="alert">
        The API did not return the remaining ticket count. Restart the updated Ticket API and
        refresh My Bookings.
      </p>
    );
  }
  const selected = Number(quantity);
  const valid = Number.isInteger(selected) && selected >= 1 && selected <= item.remainingTickets;

  return (
    <form onSubmit={submit} className="grid gap-3">
      {!verified ? <div className="flex flex-col items-start gap-3">
        <p>Cancel all {item.remainingTickets} remaining ticket(s) for this booking?</p>
        {verifiedCancellation && <button type="button" className="plain" disabled={busy}
          onClick={()=>{setVerified(true);setError("");}}>Choose quantity with verification</button>}
      </div> : challenge ? (
        <>
          {challenge.demoCode ? (
            <p role="status">
              Local demo code: <strong data-testid="demo-code">{challenge.demoCode}</strong>. Enter
              it below to cancel {quantity} ticket(s).
            </p>
          ) : (
            <p>
              Verify cancellation of {quantity} ticket(s) with the code sent to ••••{" "}
              {challenge.mobileHint}.
            </p>
          )}
          <label>
            {challenge.demoCode ? "Demo code" : "SMS code"}
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              required
            />
          </label>
        </>
      ) : (
        <>
          <button type="button" className="plain" disabled={busy} onClick={()=>{setVerified(false);setError("");}}>Cancel all remaining tickets</button>
          <label>
            Tickets to cancel
            {item.remainingTickets <= 100 ? (
              <select value={quantity} onChange={e => setQuantity(e.target.value)}>
                {Array.from({length:item.remainingTickets}, (_, i) => (
                  <option key={i+1} value={i+1}>{i+1}</option>
                ))}
              </select>
            ) : (
              <input type="number" min="1" max={item.remainingTickets} value={quantity}
                onChange={e => setQuantity(e.target.value)} required />
            )}
          </label>
          <small>
            {valid
              ? item.remainingTickets - selected + " ticket(s) will remain valid."
              : "Choose 1 to " + item.remainingTickets + " tickets."}
          </small>
          {localDemo && <p>Reviewer demo. Your verification code will appear here.</p>}
          {item.mobileHint ? (
            localDemo ? null : (
              <p>SMS to •••• {item.mobileHint}</p>
            )
          ) : (
            <>
              {!localDemo && (
                <label>
                  Mobile number
                  <input name="mobile" type="tel" autoComplete="tel" placeholder="+91…" required />
                </label>
              )}
              <label>
                Current password
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </label>
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button disabled={busy || (verified && !valid)}>
        {!verified || challenge ? "Confirm cancellation" : localDemo ? "Get demo code" : "Send SMS code"}
      </button>
      {challenge && (
        <button
          type="button"
          className="plain"
          disabled={busy}
          onClick={() => {
            setChallenge(null);
            setError("");
          }}
        >
          Request another code
        </button>
      )}
      <button
        type="button"
        className="plain"
        disabled={busy}
        onClick={() => {
          setOpen(false);
          setVerified(false);
          setQuantity(1);
          setChallenge(null);
          setError("");
        }}
      >
        Keep tickets
      </button>
    </form>
  );
}
