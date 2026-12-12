import React, { useEffect, useRef, useState } from "react";
import { HoloCard } from "../HoloCard.jsx";
import { eventArtwork } from "../lineup/Lineup.jsx";
import { ShowPoster, ShowDetails } from "./ShowPoster.jsx";

const PRESET_CATEGORIES = ["concert", "comedy", "theatre", "sports", "conference", "workshop"];

function localTime(value) {
  if (!value) return "";
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export function EventEditor({ item, busy, save, close }) {
  const initialTime = localTime(item?.startsAt);
  const [draft, setDraft] = useState(() => ({
    eventCode: item?.eventCode || "",
    name: item?.name || "",
    category: item?.category || "",
    venue: item?.venue || "",
    startsAt: initialTime,
    price: item ? String(item.ticketPriceMinor / 100) : "",
    seatsAvailable: item?.seatsAvailable ?? "",
  }));
  const first = useRef(null);
  useEffect(() => {
    first.current?.focus();
  }, []);

  function field(name, label, type = "text", props = {}) {
    return (
      <label>
        {label}
        <input
          {...props}
          name={name}
          type={type}
          required
          value={draft[name]}
          onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
        />
      </label>
    );
  }

  const minor = draft.price === "" ? null : Math.round(Number(draft.price) * 100);
  const { style } = eventArtwork({ name: draft.name, category: draft.category });
  const activeCategory = draft.category.trim().toLowerCase();

  function submit(e) {
    e.preventDefault();
    if (busy) return;
    const payload = {
      name: draft.name,
      category: draft.category,
      eventCode: draft.eventCode,
      venue: draft.venue,
      ticketPriceMinor: minor,
    };
    if (!item || draft.startsAt !== initialTime)
      payload.startsAt = new Date(draft.startsAt).toISOString();
    if (!item) payload.seatsAvailable = Number(draft.seatsAvailable);
    save(payload);
  }

  return (
    <div className="studio-editor">
      <form className="studio-form" onSubmit={submit}>
        <h2>{item ? "Edit event" : "Create event"}</h2>
        <fieldset disabled={busy}>
          <legend>Event details</legend>
          {field("name", "Name", "text", {
            ref: first,
            placeholder: "e.g. Sitar & Synth Live",
          })}
          {field("eventCode", "Event code", "text", {
            placeholder: "e.g. MUM-SITAR-26",
          })}
          {field("category", "Category", "text", {
            list: "studio-genres",
            placeholder: "Choose or type genre",
          })}
          {field("venue", "Venue", "text", {
            placeholder: "e.g. NCPA Tata Theatre · Mumbai",
          })}
          <datalist id="studio-genres">
            {PRESET_CATEGORIES.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <div className="studio-category-picks" role="group" aria-label="Quick category presets">
            {PRESET_CATEGORIES.map((genre) => (
              <button
                key={genre}
                type="button"
                className="studio-preset"
                aria-pressed={activeCategory === genre}
                onClick={() => setDraft((prev) => ({ ...prev, category: genre }))}
              >
                {genre}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Schedule and tickets</legend>
          {field("startsAt", "Local start time", "datetime-local")}
          {field("price", "Ticket price (₹)", "number", {
            min: 0,
            step: ".01",
            max: 21474836.47,
            placeholder: "499",
          })}
          {!item &&
            field("seatsAvailable", "Seats available", "number", {
              min: 0,
              max: 2147483647,
              placeholder: "60",
            })}
        </fieldset>
        <div className="studio-actions">
          <button disabled={busy}>Save event</button>
          <button type="button" className="plain" disabled={busy} onClick={close}>
            Close
          </button>
        </div>
      </form>
      <aside className="studio-preview" aria-label="Live ticket preview">
        <span className="studio-preview-label">Live pass preview · 3D</span>
        <HoloCard className={`studio-preview-pass gig-${style}`} maxTilt={5}>
          <ShowPoster {...draft} code={draft.eventCode} />
          <ShowDetails
            venue={draft.venue}
            start={draft.startsAt}
            price={Number.isSafeInteger(minor) ? minor : null}
            seats={draft.seatsAvailable}
          />
          <div className="studio-preview-stub" aria-hidden="true">
            <span>Admit pass · Backstage verified</span>
            <b>{minor == null ? "—" : minor === 0 ? "FREE" : `₹${(minor / 100).toLocaleString("en-IN")}`}</b>
          </div>
        </HoloCard>
      </aside>
    </div>
  );
}
