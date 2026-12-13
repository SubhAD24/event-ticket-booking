import React from "react";
import { money } from "../format.js";
import { eventArtwork } from "../lineup/Lineup.jsx";

const date = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

export function ShowPoster({ name, category, code, eager = false }) {
  const { style, src } = eventArtwork({ name, category });
  return (
    <div className={`studio-photo gig-${style}`}>
      {src && (
        <img
          src={src}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : "auto"}
          decoding={eager ? "sync" : "async"}
          alt=""
          width="512"
          height="512"
        />
      )}
      <div className="studio-tags">
        <span>{category || "Event"}</span>
        {code && <small>{code}</small>}
      </div>
      <h2>{name || "Your event name"}</h2>
    </div>
  );
}

export function ShowDetails({ venue, start, price, seats }) {
  const instant = new Date(start || NaN);
  const numericSeats = seats === "" || seats == null ? null : Number(seats);
  const lowSeats = Number.isFinite(numericSeats) && numericSeats <= 5;
  const pct =
    numericSeats == null
      ? 45
      : numericSeats <= 0
        ? 0
        : Math.min(100, Math.max(8, Math.round((numericSeats / 60) * 100)));

  return (
    <div className="studio-details">
      <strong>
        {Number.isNaN(instant.getTime()) ? "Date to be set" : date.format(instant) + " IST"}
      </strong>
      <p>{venue || "Venue to be set"}</p>
      <div className="studio-values">
        <b>{price == null ? "Price pending" : price === 0 ? "Free" : money(price)}</b>
        <span className={lowSeats ? "studio-low" : undefined}>
          {numericSeats == null ? "Inventory pending" : `${numericSeats} seats available`}
        </span>
      </div>
      <div className="studio-meter" aria-hidden="true">
        <div
          className={"studio-meter-fill" + (lowSeats ? " low" : "")}
          style={{ width: pct + "%" }}
        />
      </div>
    </div>
  );
}
