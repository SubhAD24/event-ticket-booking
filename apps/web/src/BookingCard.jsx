import React from "react";
import { money } from "./format.js";
import { Cancellation } from "./Cancellation.jsx";
import { HoloCard } from "./HoloCard.jsx";
import { eventArtwork, localDate, localTime } from "./lineup/Lineup.jsx";

function passStatus(b) {
  const partial = b.remainingTickets > 0 && b.cancelledTickets > 0;
  return {
    partial,
    badgeClass: partial ? "partial" : b.status === "cancelled" ? "cancelled" : "confirmed",
    label: partial ? "partially cancelled" : b.status,
  };
}

function validityPercent(valid, total) {
  if (!total || valid <= 0) return 0;
  return Math.min(100, Math.max(8, Math.round((valid / total) * 100)));
}

export function BookingCard({
  item,
  group,
  token,
  localDemo,
  verifiedCancellation,
  onExpired,
  onComplete,
  settle = false,
  index = 0,
}) {
  const bookings = group?.bookings || [item];
  const head = bookings[0];
  const eventName = group?.eventName || head.eventName;
  const venue = group?.venue || head.venue;
  const startsAt = group?.startsAt || head.startsAt;
  const { style, src } = eventArtwork({ name: eventName });
  const time = new Date(startsAt);

  const activePasses = bookings.filter((b) => b.remainingTickets > 0 && b.status !== "cancelled");
  const cancelledPasses = bookings.filter((b) => b.status === "cancelled" || b.remainingTickets === 0);

  if (bookings.length === 1) {
    const b = bookings[0];
    const status = passStatus(b);
    const pct = validityPercent(b.remainingTickets, b.tickets);

    return (
      <HoloCard
        className={`gig-card gig-${style} booking-pass`}
        settle={settle}
        style={{ "--stagger": index }}
      >
        <div className="gig-photo">
          {src && <img src={src} alt="" loading="lazy" decoding="async" width="512" height="512" />}
          <div className="booking-top-badges absolute inset-x-3.5 top-3.5 z-2 flex items-center justify-between gap-2">
            <span className={"status-badge " + status.badgeClass}>{status.label}</span>
            <span className="booking-pass-pill">
              {b.remainingTickets > 0 ? `${b.remainingTickets} valid` : "Cancelled"}
            </span>
          </div>
          <h2>{eventName}</h2>
        </div>
        <div className="booking-body">
          <time dateTime={startsAt}>
            {localDate.format(time)} · {localTime.format(time)} IST
          </time>
          <p className="booking-venue">{venue}</p>
          <div className="booking-summary-bar">
            <span className="price-tag">
              {b.tickets} ticket(s) · {money(b.totalPriceMinor)} total at purchase
            </span>
            {b.cancelledTickets > 0 && (
              <span className="pass-row-sub">
                {b.remainingTickets} valid · {b.cancelledTickets} cancelled
              </span>
            )}
          </div>
          <div className="booking-validity-track" aria-hidden="true">
            <div
              className={"booking-validity-fill" + (pct === 0 ? " empty" : "")}
              style={{ width: pct + "%" }}
            />
          </div>
          <div className="booking-pass-note flex items-center justify-between gap-2">
            <span>{b.remainingTickets > 0 ? "Digital entry pass ready" : "Booking cancelled"}</span>
            <strong>{b.remainingTickets > 0 ? `${b.remainingTickets} of ${b.tickets} valid` : "0 valid"}</strong>
          </div>
        </div>
        {b.cancellable && (
          <div className="booking-stub">
            <Cancellation
              localDemo={localDemo} verifiedCancellation={verifiedCancellation}
              item={b}
              token={token}
              onExpired={onExpired}
              complete={onComplete}
            />
          </div>
        )}
      </HoloCard>
    );
  }

  const hasActive = activePasses.length > 0;
  const totalActiveTickets = activePasses.reduce((sum, b) => sum + b.remainingTickets, 0);
  const totalActivePurchased = activePasses.reduce((sum, b) => sum + b.tickets, 0);
  const anyPartial = activePasses.some((b) => b.cancelledTickets > 0);
  const overallBadge = !hasActive ? "cancelled" : anyPartial ? "partial" : "confirmed";
  const overallLabel = !hasActive ? "cancelled" : anyPartial ? "partially cancelled" : "confirmed";
  const pct = hasActive ? validityPercent(totalActiveTickets, totalActivePurchased) : 0;

  const visibleCancelled = hasActive ? cancelledPasses : cancelledPasses.slice(1);
  const latestCancelled = !hasActive ? cancelledPasses[0] : null;
  const activeTotalSpend = activePasses.reduce(
    (sum, b) =>
      sum +
      (b.unitPriceMinor != null
        ? BigInt(b.remainingTickets) * BigInt(b.unitPriceMinor)
        : BigInt(b.totalPriceMinor)),
    0n
  );

  return (
    <HoloCard
      className={`gig-card gig-${style} booking-pass`}
      settle={settle}
      style={{ "--stagger": index }}
    >
      <div className="gig-photo">
        {src && <img src={src} alt="" loading="lazy" decoding="async" width="512" height="512" />}
        <div className="booking-top-badges absolute inset-x-3.5 top-3.5 z-2 flex items-center justify-between gap-2">
          <span className={"status-badge " + overallBadge}>{overallLabel}</span>
          <span className="booking-pass-pill">
            {hasActive
              ? `${totalActiveTickets} valid · ${activePasses.length} pass${activePasses.length > 1 ? "es" : ""}`
              : `${cancelledPasses.length} cancelled`}
          </span>
        </div>
        <h2>{eventName}</h2>
      </div>

      <div className="booking-body">
        <time dateTime={startsAt}>
          {localDate.format(time)} · {localTime.format(time)} IST
        </time>
        <p className="booking-venue">{venue}</p>

        {hasActive ? (
          <>
            <div className="booking-summary-bar">
              <span className="price-tag">
                {totalActiveTickets} valid ticket(s) · {money(activeTotalSpend)} active passes
              </span>
            </div>
            <div className="booking-validity-track" aria-hidden="true">
              <div className="booking-validity-fill" style={{ width: pct + "%" }} />
            </div>
            <div className="pass-stack">
              {activePasses.map((b) => (
                <div key={b.id} className="pass-row">
                  <div className="pass-row-head">
                    <span className="pass-row-meta">
                      {b.tickets} ticket(s) · {money(b.totalPriceMinor)} total at purchase
                    </span>
                    {b.cancelledTickets > 0 && (
                      <span className="pass-row-sub">
                        {b.remainingTickets} valid · {b.cancelledTickets} cancelled
                      </span>
                    )}
                  </div>
                  {b.cancellable && (
                    <Cancellation
                      localDemo={localDemo} verifiedCancellation={verifiedCancellation}
                      item={b}
                      token={token}
                      onExpired={onExpired}
                      complete={onComplete}
                    />
                  )}
                </div>
              ))}
            </div>
          </>
        ) : (
          latestCancelled && (
            <>
              <div className="booking-summary-bar">
                <span className="price-tag">
                  {latestCancelled.tickets} ticket(s) · {money(latestCancelled.totalPriceMinor)} total at purchase
                </span>
                <span className="pass-row-sub">
                  0 valid · {latestCancelled.cancelledTickets} cancelled
                </span>
              </div>
              <div className="booking-validity-track" aria-hidden="true">
                <div className="booking-validity-fill empty" style={{ width: "0%" }} />
              </div>
            </>
          )
        )}

        {visibleCancelled.length > 0 && (
          <details className="past-passes">
            <summary>
              {visibleCancelled.length} {hasActive ? "previous " : "earlier "}cancelled booking
              {visibleCancelled.length > 1 ? "s" : ""}
            </summary>
            <div className="past-passes-list">
              {visibleCancelled.map((b) => (
                <div key={b.id} className="past-pass-item">
                  <span>
                    {b.tickets} ticket(s) · {money(b.totalPriceMinor)}
                  </span>
                  <span>0 valid · {b.cancelledTickets} cancelled</span>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </HoloCard>
  );
}
