import assert from "node:assert/strict";
import test from "node:test";
import { remainingSeats } from "../apps/api/src/bookings/booking.rules.ts";

test("the final seat can be booked once", () => {
  assert.equal(remainingSeats(1, 1), 0);
  assert.throws(() => remainingSeats(0, 1), /INSUFFICIENT_SEATS/);
});

test("ticket counts must be positive whole numbers", () => {
  for (const quantity of [0, -1, 0.5, NaN, Infinity]) {
    assert.throws(() => remainingSeats(10, quantity), /INVALID_TICKET_COUNT/);
  }
});
