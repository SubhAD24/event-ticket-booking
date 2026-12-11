import React from "react";
import { dateTime, money } from "./format.js";
import { Cancellation } from "./Cancellation.jsx";
import { HoloCard } from "./HoloCard.jsx";

export function BookingCard({
  item,
  token,
  localDemo,
  onExpired,
  onComplete,
  settle = false,
  index = 0,
}) {
  const partial = item.remainingTickets > 0 && item.cancelledTickets > 0;
  const badgeClass = partial
    ? "partial"
    : item.status === "cancelled"
      ? "cancelled"
      : "confirmed";
  const statusLabel = partial ? "Partially cancelled" : item.status;

  return (
    <HoloCard className="ticket" settle={settle} style={{ "--stagger": index }}>
      <div className="info">
        <span className={"status-badge " + badgeClass}>{statusLabel}</span>
        <h2>{item.eventName}</h2>
        <p className="ticket-meta">
          {item.venue} · {dateTime(item.startsAt)}
        </p>
        <p className="ticket-meta">
          <span className="price-tag">
            {item.tickets} ticket(s) · {money(item.totalPriceMinor)} total at purchase
          </span>
        </p>
        {item.cancelledTickets > 0 && (
          <p>
            {item.remainingTickets} valid · {item.cancelledTickets} cancelled
          </p>
        )}
      </div>
      {item.cancellable && (
        <div className="stub">
          <Cancellation
            localDemo={localDemo}
            item={item}
            token={token}
            onExpired={onExpired}
            complete={onComplete}
          />
        </div>
      )}
    </HoloCard>
  );
}
