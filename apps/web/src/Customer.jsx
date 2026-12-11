import React, { useEffect, useRef, useState } from "react";
import { request } from "./api.js";
import { searchParams } from "./format.js";
import { BookingCard } from "./BookingCard.jsx";
import { EventCard } from "./EventCard.jsx";
import { Scene } from "./Scene.jsx";

const QUICK_CATEGORIES = [
  { label: "All events", value: "" },
  { label: "Concert", value: "concert" },
  { label: "Theatre", value: "theatre" },
  { label: "Conference", value: "conference" },
  { label: "Sports", value: "sports" },
];

function Filters({ apply, activeCategory, onQuickCategory }) {
  const formRef = useRef(null);

  function selectCategory(value) {
    if (formRef.current) {
      const input = formRef.current.elements.namedItem("category");
      if (input) input.value = value;
      apply(searchParams(new FormData(formRef.current)));
    }
    onQuickCategory(value);
  }

  return (
    <>
      <div className="category-bar" role="group" aria-label="Quick categories">
        {QUICK_CATEGORIES.map((cat) => (
          <button
            key={cat.label}
            type="button"
            className={"chip" + (activeCategory.toLowerCase() === cat.value ? " active" : "")}
            onClick={() => selectCategory(cat.value)}
          >
            {cat.label}
          </button>
        ))}
      </div>
      <form
        ref={formRef}
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          const params = searchParams(new FormData(e.currentTarget));
          onQuickCategory(params.get("category") || "");
          apply(params);
        }}
      >
        <label>
          Event name
          <input name="name" type="search" placeholder="Search events" />
        </label>
        <label>
          Venue
          <input name="venue" placeholder="Any venue" />
        </label>
        <label>
          Category
          <input name="category" placeholder="Any category" />
        </label>
        <details>
          <summary>Dates and price</summary>
          <div className="grid gap-3 mt-3">
            <label>
              From
              <input type="date" name="dateFrom" />
            </label>
            <label>
              Through
              <input type="date" name="dateTo" />
            </label>
            <label>
              Minimum ₹
              <input type="number" min="0" step=".01" name="minPrice" />
            </label>
            <label>
              Maximum ₹
              <input type="number" min="0" step=".01" name="maxPrice" />
            </label>
          </div>
        </details>
        <button>Search</button>
        <button
          className="plain"
          type="reset"
          onClick={() => {
            onQuickCategory("");
            apply(new URLSearchParams());
          }}
        >
          Clear
        </button>
      </form>
    </>
  );
}

export function Customer({ token, onExpired }) {
  const [view, setView] = useState("discover");
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [snapshot, setSnapshot] = useState(null);
  const requestKey = JSON.stringify([view, query, page, version]);
  const data = snapshot?.key === requestKey ? snapshot.value : null;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const discover = view === "discover";

  useEffect(() => {
    const ctrl = new AbortController();
    const refresh = () => setVersion((v) => v + 1);
    let timer;
    setSnapshot(null);
    setError("");
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    request(discover ? "/events/search?" + params : "/bookings/me", {
      token,
      signal: ctrl.signal,
    })
      .then((result) => {
        if (ctrl.signal.aborted) return;
        setSnapshot({ key: requestKey, value: result });
        if (discover && result.items.length) {
          const delay = Date.parse(result.items[0].startsAt) - Date.parse(result.serverTime);
          timer = setTimeout(refresh, Math.min(2147483647, Math.max(200, delay + 100)));
        }
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) {
          if (err.status === 401) onExpired();
          else setError(err.message);
        }
      });
    if (discover) window.addEventListener("focus", refresh);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [token, view, query, page, version]);

  function navigate(next) {
    setView(next);
    setNotice("");
  }

  async function change(path, body, success) {
    setPending(true);
    setNotice("");
    try {
      await request(path, { token, body });
      setView("bookings");
      setNotice(success);
    } catch (err) {
      if (err.status === 401) onExpired();
      else
        setNotice(
          err.status && err.status < 500
            ? err.message
            : "Check My Bookings to confirm the result before trying again."
        );
    } finally {
      setPending(false);
      setVersion((v) => v + 1);
    }
  }

  return (
    <section>
      <nav className="spatial-nav" aria-label="Customer navigation">
        {["discover", "bookings"].map((tab) => (
          <button
            key={tab}
            disabled={pending}
            className={tab === view ? "selected" : "plain"}
            onClick={() => navigate(tab)}
          >
            {tab === "discover" ? "Discover" : "My Bookings"}
          </button>
        ))}
      </nav>
      <div className="vista">
        <div className="vista-copy">
          <h1>{discover ? "Upcoming events" : "My Bookings"}</h1>
          <p className="vista-subtitle">
            {discover
              ? "Concerts, theatre, conferences, and live arenas with real-time availability."
              : "Your confirmed passes, purchase totals, and eligible cancellations."}
          </p>
        </div>
        <Scene compact />
      </div>
      {discover && (
        <Filters
          activeCategory={activeCategory}
          onQuickCategory={setActiveCategory}
          apply={(params) => {
            setQuery(params.toString());
            setPage(1);
            setNotice("");
          }}
        />
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="plain" onClick={() => setVersion((v) => v + 1)}>
            Retry
          </button>
        </p>
      ) : !data ? (
        <div className="skeleton-list" aria-busy="true">
          <span role="status" className="sr-only">
            Loading…
          </span>
          <div className="skeleton-card" />
          <div className="skeleton-card" />
          <div className="skeleton-card" />
        </div>
      ) : (
        <>
          {data.items.length === 0 && (
            <p>
              {discover
                ? "No upcoming events match this search."
                : "Your booked tickets will appear here."}
            </p>
          )}
          <div className="ticket-grid">
            {data.items.map((item, idx) =>
              discover ? (
                <EventCard
                  key={item.id}
                  item={item}
                  index={idx}
                  pending={pending}
                  buy={(id, tickets) =>
                    change("/events/" + id + "/book", { tickets }, "Booking confirmed.")
                  }
                />
              ) : (
                <BookingCard
                  key={item.id}
                  item={item}
                  index={idx}
                  token={token}
                  localDemo={data.localDelivery}
                  onExpired={onExpired}
                  settle={idx === 0 && notice === "Booking confirmed."}
                  onComplete={(msg) => {
                    setNotice(msg);
                    setVersion((v) => v + 1);
                  }}
                />
              )
            )}
          </div>
          {discover && (page > 1 || data.total > data.pageSize) && (
            <footer className="pagination-footer">
              <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </button>{" "}
              <span>Page {page}</span>
              <button
                disabled={page * data.pageSize >= data.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </button>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
