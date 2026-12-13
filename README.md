# Ticket Desk

Ticket Desk is a full-stack event booking app built for the Incubyte apprenticeship assessment. A customer can find an upcoming event, choose tickets, view the booked price and cancel before the event starts. An organiser can create events, edit details, increase capacity and archive events.

- **Live App (Customer):** https://event-ticket-booking-ten-lime.vercel.app
- **Live Admin Console:** https://event-ticket-booking-ten-lime.vercel.app/admin

## Local reviewer setup

**Node.js 24**, npm and Docker are required. Run these commands in the repository root.

**PowerShell**

```powershell
npm ci
docker compose up -d --wait db
$env:DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
npm run migrate
node db/seed-demo.ts
node start-reviewer.mjs
```

**Bash**

```bash
npm ci
docker compose up -d --wait db
export DATABASE_URL=postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test
npm run migrate
node db/seed-demo.ts
node start-reviewer.mjs
```

**Second terminal, either shell**

```sh
npm --prefix apps/web ci
npm --prefix apps/web run build
npm --prefix apps/web run dev
```

Open http://127.0.0.1:5173 for customer registration or http://127.0.0.1:5173/admin to create a local reviewer admin using a fresh email and a 12–128 character password. The launcher enables local delivery and reviewer registration for a loopback demo database. Public deployments use invitation-based admin registration. Each portal holds its bearer token in localStorage under a separate key, restores it on reload and removes it on sign-out. The API verifies the token and session version.

## Cloud deployment (Vercel)

[vercel.json](vercel.json) and [apps/api/src/vercel.ts](apps/api/src/vercel.ts) (bundled to [api/index.mjs](api/index.mjs)) deploy the Vite frontend (`apps/web/dist`) and Express API (`/api/*`) together on a single origin with SPA routing for `/events` and `/admin`.

1. Connect `SubhAD24/event-ticket-booking` in Vercel (Node.js `24.x`).
2. Attach a hosted PostgreSQL database (such as **Neon Postgres**) so `DATABASE_URL` is configured, and set `JWT_SECRET` (64 hex characters).
3. On first request, the Vercel API entrypoint automatically creates the PostgreSQL schema and seeds 16 Indian events when the `events` table is empty (or you can run `npm run migrate` + seed scripts manually).
4. For reviewer-friendly live evaluation, `VERIFIED_CANCELLATION=1`, `ALLOW_DEMO_OTP=1`, and `ALLOW_OPEN_ADMIN_SIGNUP=1` are enabled on the live Vercel project so reviewers can create customer and admin accounts without invitations and cancel tickets (`1`, `2`, `3`, `4`…) using the on-screen demo OTP code.

## Password recovery and ticket cancellation

On the sign-in screen choose **Forgot password?**. Enter your registered email, then enter the six-digit email code and a new password. Successful recovery expires existing sign-ins.

**Default cancellation.** In My Bookings, choose **Cancel booking**. In reviewer mode, select **Cancel all remaining tickets**, then **Confirm cancellation**. An authenticated owner can also send a POST with no body (or an empty JSON object) to `/api/bookings/:id/cancel`. Before the event starts, this returns all remaining tickets, records status `cancelled` and restores seats once. No OTP or SMS setup is required. An unauthorised caller receives 401, another user's booking returns 404, and a started or already cancelled booking returns 409.

**Optional verified quantity.** The local reviewer launcher enables this option automatically. Choose a quantity within one purchase. For other launch methods: Set `$env:VERIFIED_CANCELLATION = "1"` in PowerShell or `export VERIFIED_CANCELLATION=1` in Bash before starting the API. Open **Cancel booking**, choose **Tickets to cancel**, then request and confirm the code. Local demo mode displays the code on screen. A partial cancellation leaves the remaining tickets confirmed and preserves the original purchase total. A subsequent full cancellation returns only the outstanding seats. This is an optional quantity workflow. Owners can always request full cancellation directly.

**Real mobile delivery.** Configure an SMS-capable Twilio account and sender authorised for the destination. From the project root, copy `.env.sms.example` to the ignored `.env.sms`. Enter your Twilio account SID, auth token and sender in that private file. Keep the API terminal's existing `DATABASE_URL` and `JWT_SECRET`, stop the server, then restart it with:

```powershell
$env:VERIFIED_CANCELLATION = "1"
$env:OTP_MODE = "live"
node --env-file=.env.sms apps/api/src/server.ts
```

Use a fresh customer account for a first live check. Choose one ticket, enter your mobile number including country code and your current password, and press **Send SMS code**. The handset receives the code through the provider. Entering the code links the number and confirms the cancellation. If delivery is rejected, the API leaves the tickets valid. An accepted send can still fail downstream. Check Twilio messaging logs when the handset receives nothing. Country permissions, trial recipient restrictions and sender registration depend on the account and route. Email recovery in live mode separately requires Resend credentials. A browser cannot select local mode. Live and demo challenges have separate verification scopes. Use separate databases for public service and local demos.

Run `node --test tests/sms-delivery.test.ts` to check mode isolation and the Twilio request contract with simulated provider responses.

## Screenshots of the customer journey

The browser test captured these screens from the running application.

![Discover a future event and select two tickets](docs/prism-screens/01-discover.png)

![Confirmed booking with the purchase total](docs/prism-screens/02-confirmed.png)

![Cancelled ticket retained in My Bookings](docs/prism-screens/03-cancelled.png)

## API and product decisions

| Access | Routes |
|---|---|
| Public | POST /api/auth/register, POST /api/auth/login, POST /api/auth/forgot-password, POST /api/auth/reset-password |
| Authenticated | GET /api/events, GET /api/events/search, POST /api/events/:id/book, GET /api/bookings/me, POST /api/bookings/:id/cancel-code, POST /api/bookings/:id/cancel |
| Admin | POST /api/events, PUT /api/events/:id, DELETE /api/events/:id, POST /api/events/:id/add-seats |

Catalogue filters are name, venue, category, dateFrom/dateTo and minPrice/maxPrice. Empty filter values are ignored. A calendar date such as `2026-12-15` uses India Standard Time. A date-only `dateTo` includes that entire day. For an exact instant, include its UTC offset. An instant supplied as `dateTo` is exclusive. Encode a plus sign as `%2B` in a query string, for example `dateFrom=2026-12-15T00:00:00%2B05:30`. URLSearchParams handles this automatically. Prices use integer paise, so ₹250 is 25000. The API paginates by start time and ID. Booking accepts `{"tickets":2}`; adding seats accepts `{"seats":5}`. The database retains each purchase price even after an admin edits the event.

### Create and update an event

Send an admin bearer token and `Content-Type: application/json`. For `POST /api/events`, the request below creates 120 seats at ₹500 each. Choose a future start time when running this example.

```json
{
  "eventCode": "KOL-FOLK-01",
  "name": "Folk Night",
  "venue": "Courtyard Stage · Kolkata",
  "category": "concert",
  "startsAt": "2027-12-15T19:30:00+05:30",
  "ticketPriceMinor": 50000,
  "seatsAvailable": 120
}
```

A successful create returns 201 and the new ID in `event.id`. For `PUT /api/events/<id>`, supply only the fields being edited. This example changes future purchases to ₹700. Success returns 204. To increase inventory, use the add-seats endpoint.

```json
{"ticketPriceMinor": 70000}
```

A database lock or statement timeout returns 503 with code `DATABASE_BUSY`, a request ID and a Retry-After header. A cancelled transaction rolls back before the API responds.

Archiving a future event with confirmed tickets returns **409**. Cancelling returns inventory once and preserves booking history. Another user's booking and a missing booking both return **404**. The admin UI explains why an archive may be refused.

## How the booking code works

React, Vite and Tailwind provide the frontend. Tailwind utilities position the catalogue and booking badges, arrange the pass details and space form controls. Component CSS handles ticket perforations, artwork and 3D treatments. Express and TypeScript handle HTTP requests, Zod validates input, and PostgreSQL stores the data. Follow a purchase from `apps/api/src/bookings/book.route.ts` through `bookTickets.ts` to the SQL in the feature repositories. The event row is locked before checking availability. The seat deduction and booking insert commit together. See the [design brief](ARCHITECTURE.md) for the original plan and [decision records](docs/adr/) for implemented choices.

## Run the tests

Keep the API and web servers running for the browser test. In a third terminal, from the repository root:

```powershell
$env:OTP_MODE = "local"
$env:TEST_DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
npm test
npm --prefix apps/web test
npm run test:db
npm --prefix tests/browser ci
npm --prefix tests/browser run install:browser
npm --prefix tests/browser test
```

The database tests use the dedicated tickets_test database. The browser test registers a temporary user, books two seats, cancels and verifies restored availability. It removes its fixtures. In Bash, set the same two test variables with `export OTP_MODE=local` and `export TEST_DATABASE_URL=postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test`, then run the npm commands above. To view the detailed browser report, run `npm --prefix tests/browser run report`. The [test summary](docs/TEST-REPORT.md) records the observed suite results.

## Image credits

The Indian Event Lineup, Concert and Backstage design packages identify their original demo artwork as AI-generated. The organiser studio reuses the catalogue artwork. Ten JPEG posters from the supplied project were converted to WebP for this revision. Individual creator or licence records for those additional source JPEGs were unavailable. The customer screenshots were captured from this application by Playwright.

## My AI Usage

I used ChatGPT/Codex throughout the assessment. The review supplied in the assessment conversation identified database resilience, cancellation, search, coverage and documentation issues. Codex used those findings to implement and test this revision. It drafted substantial parts of the application and tests, including PostgreSQL transactions, authentication, the customer and admin interfaces, the Playwright journey, and documentation. It packaged changes as incremental Git bundles and helped me troubleshoot Windows setup and dependency upgrades.

I applied the changes locally, ran the migrations against PostgreSQL, ran the integration and browser tests, and checked the customer flow in the browser. One example of the review process was a failed database test run: Docker Desktop's Linux engine was unavailable, the app returned connection errors, and the suite passed after the database was healthy. AI accelerated drafting, while running the code on my own machine exposed setup and integration issues that generated code alone could not verify.

I used ChatGPT/Codex, Antigravity, Gemini and Claude during this project. The supplied conversation links and chat export are in [prompts/](prompts/). Codex also implemented the quantity selection, recovery and SMS workflows, helped create the interactive concert scenes, and created the category poster treatments in CSS.
