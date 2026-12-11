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

**Local demonstration.** Start the API with `OTP_MODE=local`. Each email or SMS code goes into a separate file under the ignored `.ticket-outbox` directory. For a single-user demo, read the latest code in a second PowerShell window at the project root.

```powershell
Get-ChildItem .ticket-outbox -Filter *.txt | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Get-Content
```

**Live delivery.** Set `OTP_MODE=live` on the API process. Configure `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM` for SMS, and `RESEND_API_KEY` and `RESET_FROM_EMAIL` for email. Supply a sender authorised by each provider for the destination. Restart the API after changing settings. Credentials belong in the process environment. Provider delivery and charges depend on the account and destination. Codes expire after ten minutes and allow five guesses. A replacement code can be requested after a minute. Real provider delivery needs a separate acceptance check.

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
