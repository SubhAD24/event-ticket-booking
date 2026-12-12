import React, { useEffect, useState } from "react";
import { request } from "./api.js";
import { money } from "./format.js";
import { BookingCard } from "./BookingCard.jsx";
import { Scene } from "./ConcertScene.jsx";
import { LineupCard, LineupFilters } from "./lineup/Lineup.jsx";

function groupBookings(items) {
  const byEvent = new Map();
  for (const item of items) {
    const key = item.eventId || item.eventName;
    if (!byEvent.has(key)) {
      byEvent.set(key, {
        eventId: item.eventId,
        eventName: item.eventName,
        venue: item.venue,
        startsAt: item.startsAt,
        bookings: [],
      });
    }
    byEvent.get(key).bookings.push(item);
  }
  return Array.from(byEvent.values());
}

export function Customer({ token, onExpired }) {
  const [view, setView] = useState(() => {
    try {
      return window.sessionStorage.getItem("ticketdesk.customer.view") === "bookings"
        ? "bookings"
        : "discover";
    } catch {
      return "discover";
    }
  });
  const [query, setQuery] = useState("");
  const [bookingFilter, setBookingFilter] = useState("all");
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

  useEffect(() => {
    try {
      window.sessionStorage.setItem("ticketdesk.customer.view", view);
    } catch {
      // Ignore storage access restrictions
    }
  }, [view]);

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
      setBookingFilter("all");
      setNotice(success);
    } catch (err) {
      if (err.status === 401) onExpired();
      else
        setNotice(
          (err.status && err.status < 500) || err.code === "DATABASE_BUSY"
            ? err.message
            : "Check My Bookings to confirm the result before trying again."
        );
    } finally {
      setPending(false);
      setVersion((v) => v + 1);
    }
  }

  const bookingGroups = !discover && data?.items ? groupBookings(data.items) : [];
  const filteredGroups = bookingGroups.filter((group) => {
    if (bookingFilter === "active") {
      return group.bookings.some((b) => b.remainingTickets > 0 && b.status !== "cancelled");
    }
    if (bookingFilter === "cancelled") {
      return group.bookings.some((b) => b.status === "cancelled" || b.cancelledTickets > 0);
    }
    return true;
  });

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
          {discover && page === 1 && data?.items?.length > 0 && (
            <p className="rang-next">
              Next up · {data.items[0].name} · {data.items[0].venue}
            </p>
          )}
          {!discover && <p>Your tickets, festival passes, and cancellation details.</p>}
        </div>
        <Scene compact />
      </div>
      {discover && (
        <LineupFilters
          query={query}
          apply={(params) => {
            setQuery(params.toString());
            setPage(1);
            setNotice("");
          }}
        />
      )}
      {!discover && data && data.items.length > 0 && (
        <div className="booking-toolbar">
          <div className="booking-stats">
            <span className="booking-stat">
              <strong>{bookingGroups.length}</strong> event{bookingGroups.length === 1 ? "" : "s"}
            </span>
            <span className="booking-stat">
              <strong>
                {data.items.reduce((sum, b) => sum + (b.remainingTickets || 0), 0)}
              </strong>{" "}
              valid ticket
              {data.items.reduce((sum, b) => sum + (b.remainingTickets || 0), 0) === 1 ? "" : "s"}
            </span>
            {data.items.some((b) => b.remainingTickets > 0 && b.status !== "cancelled") && (
              <span className="booking-stat">
                <strong>
                  {money(
                    data.items
                      .filter((b) => b.remainingTickets > 0 && b.status !== "cancelled")
                      .reduce(
                        (sum, b) =>
                          sum +
                          (b.unitPriceMinor != null
                            ? BigInt(b.remainingTickets) * BigInt(b.unitPriceMinor)
                            : BigInt(b.totalPriceMinor)),
                        0n
                      )
                  )}
                </strong>{" "}
                active value
              </span>
            )}
          </div>
          <div className="gig-genres" role="group" aria-label="Filter bookings">
            {[
              ["all", "All passes"],
              ["active", "Active"],
              ["cancelled", "Cancelled"],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={bookingFilter === key}
                onClick={() => setBookingFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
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
          {data.items.length === 0 ? (
            <p>
              {discover
                ? "No upcoming events match this search."
                : "Your booked tickets will appear here."}
            </p>
          ) : (
            !discover &&
            filteredGroups.length === 0 && <p>No bookings match this filter.</p>
          )}
          <div className="ticket-grid">
            {discover
              ? data.items.map((item, idx) => (
                  <LineupCard
                    key={item.id}
                    item={item}
                    index={idx}
                    pending={pending}
                    buy={(id, tickets) =>
                      change("/events/" + id + "/book", { tickets }, "Booking confirmed.")
                    }
                  />
                ))
              : filteredGroups.map((group, idx) => (
                  <BookingCard
                    key={group.eventId || group.eventName}
                    group={group}
                    index={idx}
                    token={token}
                    localDemo={data.localDelivery} verifiedCancellation={data.verifiedCancellation}
                    onExpired={onExpired}
                    settle={idx === 0 && notice === "Booking confirmed."}
                    onComplete={(msg) => {
                      setNotice(msg);
                      setVersion((v) => v + 1);
                    }}
                  />
                ))}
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
