import React, { useState } from "react";
import { money, searchParams } from "../format.js";
import { HoloCard } from "../HoloCard.jsx";
import "./lineup.css";

const photos = import.meta.glob("./*.{webp,jpg,png}", { eager: true, import: "default" });
const genres = ["All events", "Concert", "Comedy", "Theatre", "Sports", "Workshop", "Conference"];
export const localDate = new Intl.DateTimeFormat("en-IN", {
  weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata"
});
export const localTime = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function artwork({name = "", category = ""}) {
  const subject = (name + " " + category).toLowerCase();
  for (const [pattern, file] of [
    [/comedy|comic|stand.up|hasya|\bmic\b/, "comedy"], [/baul|ektara/, "baul"], [/dhol|percussion|bhangra/, "dhol"],
    [/sitar|sarod|santoor|veena/, "sitar"], [/qawwali|sufi|ghazal/, "qawwali"], [/tabla|flute|bansuri|jugalbandi/, "tabla"],
    [/chhau|folk/, "chhau"], [/kathak|dance|bharatanatyam|odissi/, "dance"],
    [/natya|rasa|theatre|drama|play|monologue|dastangoi/, "theatre"],
    [/cricket|t20|ipl/, "cricket"], [/kabaddi|arena|wrestling|kushti/, "kabaddi"],
    [/marathon|run|cyclothon|sports/, "marathon"],
    [/block print|print|pottery|craft|workshop/, "print"],
    [/indie\s*tech|audio\b/, "indietech"],
    [/conference|tech|forum|summit|meetup/, "conference"],
    [/concert|jazz|music|singer|indie|band|acoustic/, "singer"]
  ]) if (pattern.test(subject)) return file;
  return "singer";
}

export function eventArtwork(item) {
  const style = artwork(item);
  const src = photos["./" + style + ".webp"] || photos["./" + style + ".jpg"] || photos["./" + style + ".png"];
  return { style, src };
}

export function LineupFilters({ apply, query }) {
  const active = new URLSearchParams(query).get("category")?.toLowerCase() || "";
  function choose(form, value) {
    form.elements.namedItem("category").value = value;
    apply(searchParams(new FormData(form)));
  }
  return <form className="gig-filters" onSubmit={e => {e.preventDefault(); apply(searchParams(new FormData(e.currentTarget)));}}>
    <div className="gig-genres" role="group" aria-label="Event categories">
      {genres.map((genre, index) => {
        const value = index ? genre.toLowerCase() : "";
        return <button key={genre} type="button" aria-pressed={active === value}
          onClick={e => choose(e.currentTarget.form, value)}>{genre}</button>;
      })}
    </div>
    <div className="gig-fields">
      <label>Event name<input name="name" type="search" placeholder="Search the lineup" defaultValue={new URLSearchParams(query).get("name") || ""}/></label>
      <label>Venue<input name="venue" placeholder="Venue or city" defaultValue={new URLSearchParams(query).get("venue") || ""}/></label>
      <label>Category<input name="category" placeholder="Any category" defaultValue={active}/></label>
      <details><summary>Dates and price</summary><div className="gig-range">
        <label>From<input name="dateFrom" type="date"/></label><label>Through<input name="dateTo" type="date"/></label>
        <label>Minimum ₹<input name="minPrice" type="number" min="0" step=".01"/></label>
        <label>Maximum ₹<input name="maxPrice" type="number" min="0" step=".01"/></label>
      </div></details>
      <button>Search</button><button type="button" className="gig-clear" onClick={e=>{
        const form=e.currentTarget.form;
        for(const input of form.querySelectorAll("input")) input.value="";
        apply(new URLSearchParams());
      }}>Clear</button>
    </div>
  </form>;
}

export function LineupCard({ item, buy, pending, index = 0 }) {
  const [quantity, setQuantity] = useState("1");
  const n = Number(quantity);
  const valid = Number.isSafeInteger(n) && n >= 1 && n <= item.seatsAvailable;
  const disabled = pending || !item.bookable;
  const { style, src } = eventArtwork(item);
  const time = new Date(item.startsAt);
  const lowSeats = !item.soldOut && item.seatsAvailable <= 5;
  const meterPct = item.soldOut ? 0 : Math.min(100, Math.max(8, Math.round((item.seatsAvailable / 60) * 100)));

  return (
    <HoloCard className={"gig-card gig-" + style} style={{ "--stagger": index }}>
      <div className="gig-photo">
        {src && (
          <img
            src={src}
            alt=""
            loading={index < 6 ? "eager" : "lazy"}
            fetchPriority={index < 4 ? "high" : "auto"}
            decoding={index < 6 ? "sync" : "async"}
            width="512"
            height="512"
          />
        )}
        <div className="gig-top-badges">
          <span className="gig-type">{item.category}</span>
          {item.soldOut ? (
            <span className="gig-status-pill sold">Sold out</span>
          ) : lowSeats ? (
            <span className="gig-status-pill hot">Only {item.seatsAvailable} left</span>
          ) : item.ticketPriceMinor === 0 ? (
            <span className="gig-status-pill free">Free entry</span>
          ) : null}
        </div>
        <h2>{item.name}</h2>
      </div>
      <div className="gig-details">
        <time dateTime={item.startsAt}>
          {localDate.format(time)} · {localTime.format(time)} IST
        </time>
        <p>{item.venue}</p>
        <div className="gig-price">
          <strong>{item.ticketPriceMinor === 0 ? "Free" : money(item.ticketPriceMinor)}</strong>{" "}
          {item.ticketPriceMinor === 0 ? "RSVP" : "per ticket"}
          <span>{item.soldOut ? "Sold out" : item.seatsAvailable + " seats left"}</span>
        </div>
        <div className="gig-meter" aria-hidden="true">
          <div className={"gig-meter-fill" + (lowSeats ? " low" : "")} style={{ width: meterPct + "%" }} />
        </div>
      </div>
      <form
        className="gig-buy"
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled && valid) buy(item.id, n);
        }}
      >
        <div className="gig-step">
          <button
            type="button"
            aria-label="Decrease tickets"
            disabled={disabled || !(n > 1)}
            onClick={() => setQuantity(String(n - 1))}
          >
            −
          </button>
          <input
            aria-label="Tickets"
            type="number"
            value={quantity}
            disabled={disabled}
            min="1"
            max={item.seatsAvailable}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <button
            type="button"
            aria-label="Increase tickets"
            disabled={disabled || n >= item.seatsAvailable}
            onClick={() => setQuantity(String(Math.max(1, n + 1)))}
          >
            +
          </button>
        </div>
        <button disabled={disabled || !valid}>
          {item.soldOut
            ? "Sold out"
            : !item.bookable
              ? "Unavailable"
              : valid
                ? "Book · " + money(BigInt(n) * BigInt(item.ticketPriceMinor))
                : "Book tickets"}
        </button>
      </form>
    </HoloCard>
  );
}
