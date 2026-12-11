import React, { useId, useState } from "react";
import { dateTime, money } from "./format.js";
import { HoloCard } from "./HoloCard.jsx";

export function EventCard({ item, buy, pending, index = 0 }) {
  const inputId = useId();
  const [quantity, setQuantity] = useState("1");
  const n = Number(quantity);
  const valid = Number.isInteger(n) && n >= 1 && n <= item.seatsAvailable;
  const poster = /concert|music|jazz|symph|acoustic/i.test(item.category)
    ? "sound"
    : /theatre|stage|film|drama/i.test(item.category)
      ? "stage-light"
      : "signal";
  const meterPct = item.soldOut
    ? 0
    : Math.min(100, Math.max(8, Math.round((item.seatsAvailable / 50) * 100)));
  const lowSeats = !item.soldOut && item.seatsAvailable <= 5;

  return (
    <HoloCard className="ticket event-pass" style={{ "--stagger": index }}>
      <div aria-hidden="true" className={"poster " + poster}>
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="info">
        <small>{item.category}</small>
        <h2>{item.name}</h2>
        <p className="ticket-meta">
          <span>
            {item.venue} · {dateTime(item.startsAt)}
          </span>
        </p>
        <p className="ticket-meta">
          <span className="price-tag">{money(item.ticketPriceMinor)} per ticket</span>
          <span>· {item.soldOut ? "Sold out" : item.seatsAvailable + " seats left"}</span>
        </p>
        <div className="seat-meter" aria-hidden="true">
          <div className={"seat-fill" + (lowSeats ? " low" : "")} style={{ width: meterPct + "%" }} />
        </div>
      </div>
      <form
        className="stub"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && item.bookable) buy(item.id, n);
        }}
      >
        <div className="grid gap-1.5">
          <label htmlFor={inputId}>Tickets</label>
          <div className="qty-row">
            <button
              type="button"
              className="plain qty-step"
              aria-label="Decrease tickets"
              disabled={!item.bookable || pending || !Number.isInteger(n) || n <= 1}
              onClick={() => setQuantity(String(Math.max(1, n - 1)))}
            >
              −
            </button>
            <input
              id={inputId}
              type="number"
              min="1"
              max={item.seatsAvailable}
              value={quantity}
              disabled={!item.bookable || pending}
              onChange={(e) => setQuantity(e.target.value)}
            />
            <button
              type="button"
              className="plain qty-step"
              aria-label="Increase tickets"
              disabled={!item.bookable || pending || (Number.isInteger(n) && n >= item.seatsAvailable)}
              onClick={() =>
                setQuantity(String(Math.min(item.seatsAvailable, (Number.isInteger(n) ? n : 0) + 1)))
              }
            >
              +
            </button>
          </div>
        </div>
        <button disabled={!item.bookable || !valid || pending}>
          {item.soldOut
            ? "Sold out"
            : valid
              ? "Book · " + money(BigInt(n) * BigInt(item.ticketPriceMinor))
              : "Book tickets"}
        </button>
      </form>
    </HoloCard>
  );
}
