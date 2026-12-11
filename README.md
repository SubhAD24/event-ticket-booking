# Ticket Desk

Ticket Desk is a full-stack event booking app built for the Incubyte apprenticeship assessment. A customer can find an upcoming event, choose tickets, view the booked price and cancel before the event starts. An organiser can create events, edit details, increase capacity and archive events.

## Run locally on Windows

Use Node.js 24.14.1 (the version used for the assessment), npm, Git and Docker Desktop with its Linux engine running. From the root of a fresh clone, use PowerShell.

**Terminal 1 — database and API**

```powershell
npm ci
docker compose up -d --wait db
$env:DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
$env:OTP_MODE = "local"
$env:JWT_SECRET = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run migrate
node db/seed-demo.ts
npm start
```

The API listens on port 3000. Keep this terminal open. The seed creates three sample events and preserves existing seat counts on subsequent runs.

**Terminal 2 — web app**

```powershell
npm --prefix apps/web ci
npm --prefix apps/web run build
npm --prefix apps/web run dev
```

Open http://127.0.0.1:5173, choose **New here? Create an account**, and register using a password of 12–128 characters. Use the search filters or choose a seeded event. The token is held in page memory; sign in again after a reload.

**Try the admin view.** Register a separate demo account. In a third PowerShell terminal at the repository root, promote that account in the local database. Sign out and back in, then choose **Manage events**.

```powershell
$env:DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
$email = Read-Host "Email of your registered local demo admin"
node db/promote-demo-admin.ts $email
```

## Password recovery and ticket cancellation

On the sign-in screen choose **Forgot password?**. Enter your registered email, then enter the six-digit email code and a new password. Successful recovery expires existing sign-ins.

In **My Bookings**, choose **Cancel booking**, select a quantity, and request an SMS code. The first time, enter your mobile number with country code and confirm your current password. Successful verification links the phone to the account. Later requests use that linked phone. Confirming one ticket from a booking of three returns one seat to sale and leaves two valid. Each further cancellation requires a new code. Purchase totals retain the original price.

**Reviewer cancellation walkthrough.** With the API running in local mode on a local demo or test database, book two tickets, open My Bookings, select one ticket to cancel, enter the current password when prompted, then choose **Get demo code**. Copy the six-digit code shown on that booking into **Demo code** and confirm. One ticket remains valid. The demo exercises expiry, one-time use and inventory changes using PostgreSQL. It does not send SMS or register a verified phone. Local email password recovery still uses the private outbox.

**Real mobile delivery.** Configure an SMS-capable Twilio account and sender authorised for the destination. From the project root, copy `.env.sms.example` to the ignored `.env.sms`. Enter your Twilio account SID, auth token and sender in that private file. Keep the API terminal's existing `DATABASE_URL` and `JWT_SECRET`, stop the server, then restart it with:

```powershell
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

Catalogue filters are name, venue, category, dateFrom/dateTo and minPrice/maxPrice. Dates include offsets; the upper date bound is exclusive. Prices use integer paise, so ₹250 is 25000. The API paginates by start time and ID. Booking accepts `{"tickets":2}`; adding seats accepts `{"seats":5}`. The database retains each purchase price even after an admin edits the event.

Archiving a future event with confirmed tickets returns **409**. Cancelling returns inventory once and preserves booking history. Another user's booking and a missing booking both return **404**. The admin UI explains why an archive may be refused.

## How the booking code works

React, Vite and Tailwind provide the frontend. Express and TypeScript handle HTTP requests, Zod validates input, and PostgreSQL stores the data. Follow a purchase from `apps/api/src/bookings/book.route.ts` through `bookTickets.ts` to the SQL in the feature repositories. The event row is locked before checking availability. The seat deduction and booking insert commit together. See the [design brief](ARCHITECTURE.md) for the original plan and [decision records](docs/adr/) for implemented choices.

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

The database tests use the dedicated tickets_test database. The browser test registers a temporary user, books two seats, cancels and verifies restored availability. It removes its fixtures. To view the detailed browser report, run `npm --prefix tests/browser run report`. The [test summary](docs/TEST-REPORT.md) records the observed suite results.

## My AI Usage

I used ChatGPT/Codex throughout the assessment. It drafted substantial parts of the application and tests, including PostgreSQL transactions, authentication, the customer and admin interfaces, the Playwright journey, and documentation. It packaged changes as incremental Git bundles and helped me troubleshoot Windows setup and dependency upgrades.

I applied the changes locally, ran the migrations against PostgreSQL, ran the integration and browser tests, and checked the customer flow in the browser. One example of the review process was a failed database test run: Docker Desktop's Linux engine was unavailable, the app returned connection errors, and the suite passed after the database was healthy. AI accelerated drafting, while running the code on my own machine exposed setup and integration issues that generated code alone could not verify.

Assessment conversation records are collected in [prompts/](prompts/). Codex also implemented the quantity selection, recovery and SMS workflows, drew the interactive 3D stage in Canvas, and created the category poster treatments in CSS.
