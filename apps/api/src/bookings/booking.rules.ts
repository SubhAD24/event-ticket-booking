export function remainingSeats(available: number, requested: number): number {
  if (!Number.isSafeInteger(requested) || requested < 1) {
    throw new Error("INVALID_TICKET_COUNT");
  }
  if (requested > available) throw new Error("INSUFFICIENT_SEATS");
  return available - requested;
}
