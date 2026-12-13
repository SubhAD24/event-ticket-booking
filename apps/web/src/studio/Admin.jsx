import React, { useEffect, useRef, useState } from "react";
import { request } from "../api.js";
import { HoloCard } from "../HoloCard.jsx";
import { eventArtwork } from "../lineup/Lineup.jsx";
import { EventEditor } from "./EventEditor.jsx";
import { ShowPoster, ShowDetails } from "./ShowPoster.jsx";
import "./studio.css";

function ManageCard({ item, index, busy, edit, archiving, askArchive, mutate }) {
  const path = "/events/" + item.id;
  const { style } = eventArtwork({ name: item.name, category: item.category });

  return (
    <HoloCard className={`studio-card gig-${style}`} style={{ "--stagger": index }}>
      <ShowPoster name={item.name} category={item.category} code={item.eventCode} eager={index < 4} />
      <ShowDetails
        venue={item.venue}
        start={item.startsAt}
        price={item.ticketPriceMinor}
        seats={item.seatsAvailable}
      />
      <div className="studio-tools">
        <div className="studio-actions">
          <button type="button" className="studio-edit-btn" disabled={busy} onClick={edit}>
            Edit
          </button>
          <button
            type="button"
            className="studio-archive-btn"
            disabled={busy}
            onClick={() => askArchive(item.id)}
          >
            Archive
          </button>
        </div>
        {archiving && (
          <div className="studio-confirm">
            <p>
              Archive {item.name}? Upcoming events with confirmed tickets must stay available.
            </p>
            <div className="studio-confirm-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => mutate(path, "DELETE", undefined, "Event archived.")}
              >
                Confirm archive
              </button>
              <button type="button" disabled={busy} onClick={() => askArchive("")}>
                Keep event
              </button>
            </div>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const formEl = e.currentTarget;
            const seats = Number(new FormData(formEl).get("seats"));
            mutate(path + "/add-seats", "POST", { seats }, "Seats added.", () => formEl.reset());
          }}
        >
          <label>
            Additional seats
            <input type="number" name="seats" min="1" max="2147483647" placeholder="Qty" required />
          </label>
          <button disabled={busy}>Add seats</button>
        </form>
      </div>
    </HoloCard>
  );
}

export function Admin({ token, onExpired }) {
  const [page, setPage] = useState(1);
  const [version, reload] = useState(0);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [archive, askArchive] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filterText, setFilterText] = useState("");
  const saving = useRef(false);
  const expired = useRef(onExpired);
  expired.current = onExpired;

  useEffect(() => {
    const ctrl = new AbortController();
    setError("");
    request("/events?page=" + page, { token, signal: ctrl.signal })
      .then((result) => {
        if (ctrl.signal.aborted) return;
        if (!result.items.length && page > 1) setPage(page - 1);
        else setData(result);
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return;
        if (err.status === 401) expired.current();
        else setError(err.message);
      });
    return () => ctrl.abort();
  }, [token, page, version]);

  async function mutate(path, method, body, message, onDone) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(path, { token, method, body });
      onDone?.();
      setForm(null);
      askArchive("");
      setNotice(message);
      reload((n) => n + 1);
    } catch (err) {
      if (err.status === 401) onExpired();
      else setError(err.message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function open(item) {
    setError("");
    setNotice("");
    askArchive("");
    setForm(item);
  }

  const items = data?.items || [];
  const needle = filterText.trim().toLowerCase();
  const visibleItems = needle
    ? items.filter((item) =>
        [item.name, item.venue, item.category, item.eventCode]
          .filter(Boolean)
          .some((field) => field.toLowerCase().includes(needle))
      )
    : items;

  const openSeats = items.reduce((sum, item) => sum + (item.seatsAvailable || 0), 0);
  const lowInventoryCount = items.filter((item) => (item.seatsAvailable || 0) <= 5).length;

  return (
    <section className="studio">
      <div className="studio-heading">
        <div>
          <h1>Manage events</h1>
          {data && (
            <p>
              {data.total} upcoming {data.total === 1 ? "event" : "events"}
            </p>
          )}
        </div>
        {!form && (
          <button disabled={busy} onClick={() => open({})}>
            Create event
          </button>
        )}
      </div>

      {data && items.length > 0 && (
        <div className="studio-toolbar">
          <div className="studio-metrics">
            <span className="studio-metric">
              <strong>{data.total}</strong> listed
            </span>
            <span className="studio-metric">
              <strong>{openSeats}</strong> seats open on page
            </span>
            {lowInventoryCount > 0 && (
              <span className="studio-metric warn">
                <strong>{lowInventoryCount}</strong> low stock
              </span>
            )}
          </div>
          <label className="studio-search">
            <span className="sr-only">Filter events</span>
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Quick filter by name, venue, code…"
            />
          </label>
        </div>
      )}

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {form && (
        <EventEditor
          key={form.id || "new"}
          item={form.id ? form : null}
          busy={busy}
          close={() => setForm(null)}
          save={(body) =>
            mutate(
              form.id ? "/events/" + form.id : "/events",
              form.id ? "PUT" : "POST",
              body,
              "Event saved."
            )
          }
        />
      )}
      {!data &&
        (error ? (
          <button onClick={() => reload((n) => n + 1)}>Refresh events</button>
        ) : (
          <p role="status">Loading events…</p>
        ))}
      {data && !data.items.length && <p>No upcoming events.</p>}
      {data && data.items.length > 0 && visibleItems.length === 0 && (
        <p>No events on this page match “{filterText}”.</p>
      )}
      <div className="studio-grid">
        {visibleItems.map((item, idx) => (
          <ManageCard
            key={item.id}
            item={item}
            index={idx}
            busy={busy || !!form}
            edit={() => open(item)}
            archiving={archive === item.id}
            askArchive={askArchive}
            mutate={mutate}
          />
        ))}
      </div>
      {data && (page > 1 || data.total > data.pageSize) && (
        <footer className="studio-pagination">
          <button disabled={!!form || busy || page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>{" "}
          <span>Page {page}</span>{" "}
          <button
            disabled={!!form || busy || page * data.pageSize >= data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </footer>
      )}
    </section>
  );
}
