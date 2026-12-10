import { z } from "zod";

const quantity = z.number().int().min(0).max(2147483647);
const label = z.string().trim().min(1).max(200);

export const createEventBody = z.strictObject({
  eventCode: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9-]+$/).toUpperCase(),
  name: label, venue: label, category: label,
  startsAt: z.iso.datetime({ offset: true }), ticketPriceMinor: quantity, seatsAvailable: quantity,
});

export type NewEvent = z.infer<typeof createEventBody>;
