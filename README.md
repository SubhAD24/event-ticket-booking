# Event Ticket Booking System • starter checkpoint

## Run on Windows 11

Use Node.js 24.7 or later in the Node 24 series, Git, and Docker Desktop running Linux containers. Clone the starter bundle using the command supplied with it. Then run these commands in PowerShell from the repository root.

```powershell
npm install
npm test
docker compose up -d --wait db
$env:DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
$env:TEST_DATABASE_URL = $env:DATABASE_URL
npm run migrate
npm run test:db
```

Commit package-lock.json after a successful install. Subsequent clean clones should use npm ci. The Compose credentials are local test fixtures. Keep deployed secrets out of Git.

## What exists

The booking use case and PostgreSQL migration are included. The starter's last-seat integration test passed on the developer's Windows machine. The local Express API now supports customer registration. Run `npm start` with DATABASE_URL set. POST JSON with email and password to /api/auth/register. On success the response contains only user.id, email and role. Passwords must contain 12–128 characters. The database enforces unique normalised emails. The three dependency-free unit tests pass; the new registration integration suite requires verification against the migrated PostgreSQL database. The frontend remains an upcoming milestone.

## My AI Usage

ChatGPT helped design the architecture, prepare the test cases and draft this starter. The two unit tests were observed failing before the rule was implemented and passing afterwards. The PostgreSQL path has not yet been executed in the starter environment. During development, extend this section with your own review, changes, observed results and reflections. Include original assessment-related conversation exports or approved share links under prompts/ before submission.

## Start-to-finish checklist

1. **Restore and verify.** Clone the bundle, inspect git log, run the commands above and record the actual results. Resolve any migration or integration failure before adding features. Keep this history when creating a new empty GitHub remote.
2. **Establish tooling.** Pin dependencies via the lockfile. Add TypeScript type-checking and Node/pg types, environment validation, Express and central errors. Add CI with isolated PostgreSQL, migration and test steps. Keep the unit suite independent of the database.
3. **Identity.** Write failing tests for registration, duplicate email, login, invalid token and admin-only access. Implement normalised emails, Argon2id, JWT and the local admin seed. Test 401 and 403 at HTTP level.
4. **Catalogue.** Implement admin create, edit, archive and add-seats. Test globally unique codes including archived codes. Build the shared upcoming-events query for list and all five filters. Test pagination, server flags, time boundaries and permissions.
5. **Booking.** Wire the starter use case to the authenticated book endpoint. Cover invalid quantities, overselling, past events, rollback and price snapshots. Add the deterministic lock-wait-across-start test and the 50-request case. Run integration tests on real PostgreSQL.
6. **History and cancellation.** Implement My Bookings and owner-only cancellation. Lock event then booking. Verify one restoration on double cancellation, 404 for another user's booking, and 409 for deletion of an upcoming event with confirmed purchases. Document archive policy.
7. **React UI.** Implement auth, discovery and filters, quantity selection and total, My Bookings with cancellation, and admin management. Connect each flow to the real API. Show pending, empty, sold-out, started, conflict and error states. Check mobile, keyboard and reduced motion. Credit visual assets.
8. **End-to-end proof.** Run one Playwright journey from booking through cancellation. Verify admin and customer flows manually. Record screenshots and actual unit, integration and browser results. Document commands, environment and any remaining limitations.
9. **Prepare submission.** Finish README setup, architecture decisions, screenshots, My AI Usage and test report. Preserve unedited exports of every assessment AI session, including this one and Stitch (permitted redactions only). Add the required AI co-author trailer to each assisted commit. Check that secrets and dependencies are excluded.
10. **Clean clone and submit.** Follow README on a clean clone with an empty database. Verify migrations, seed, frontend, backend and tests. Share the public GitHub URL or create and verify the final Git bundle per the invitation. Check the actual destination and timezone; the slide lists 13 December at 10 PM. Deployment and Three.js are optional after verification.

## Customer login

POST /api/auth/login accepts email and password. A successful response includes accessToken, tokenType (Bearer) and expiresIn (3600 seconds). A wrong password and an unknown account share the same 401 error. The login integration case verifies the signature, subject, role, issuer, audience and expiry using a per-run test key.

Starting the server also requires JWT_SECRET, a random 32-byte secret encoded as hex. For a local interactive Windows Command Prompt, generate a key for this session with the command below. Keep the same secret across restarts that should accept the same tokens. The tests inject a key independently.

```cmd
for /f %K in ('node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"') do @set "JWT_SECRET=%K"
```

AI assistance for this increment included drafting the login tests, password verification, token issuance and setup instructions. Record the final results of the PostgreSQL test run and your own review in My AI Usage.

## Admin event creation

POST /api/events accepts an admin bearer token. Use eventCode, name, venue, category, startsAt (ISO with timezone), ticketPriceMinor (integer paise) and seatsAvailable. For example, 25000 means ₹250. The API validates the token and checks the current database role. A new event returns 201, an existing code returns 409, and a past start or invalid inventory returns 400. The database owns code uniqueness. Public signup always creates customers.

For manual local testing, register your own demo account, then promote that exact account in the local database with a parameterised update or a psql session. Sign in again. The integration suite provisions its own admin and customer fixtures and exercises both through the login endpoint. This increment adds no dependencies or migrations.

AI assistance covered the access-control middleware, event schema, SQL and test design. Record your own review and observed integration results in My AI Usage.

## Discover upcoming events

GET /api/events and GET /api/events/search accept a customer or admin bearer token and return the same catalogue. Both omit archived events and events that have already started. Sold-out upcoming events remain visible with bookable=false.

| Query keys | Behaviour |
|---|---|
| name, venue | Case-insensitive literal substring. |
| category | Case-insensitive exact match. |
| dateFrom, dateTo | ISO timestamps with a timezone and up to millisecond precision. Lower bound inclusive, upper bound exclusive. |
| minPrice, maxPrice | Inclusive integer **paise** bounds. For a ₹250 ceiling send maxPrice=25000. |
| page, pageSize | Start at page 1. Default page size 20, maximum 100. |

Combine filters to narrow results. Example: GET /api/events/search?category=concert&venue=hall&maxPrice=25000&pageSize=10. Each response contains items, page, pageSize, total and serverTime. Events sort by start time then ID. Empty pages return an empty array and preserve the total count. Invalid filters return 400.

AI assistance covered query validation, SQL, access-control reuse and catalogue tests. Include the session in the assessment AI history and record the observed PostgreSQL results.

## Book tickets

Send POST /api/events/:id/book with a bearer token and JSON such as `{"tickets":2}`. A 201 response contains booking.id, eventId, tickets and status. The API derives the owner from the token and saves the unit price and total from the locked event. Invalid quantities return 400, unavailable events return 404, and a past start or insufficient inventory returns 409. After an ambiguous network failure, avoid automatically repeating a purchase.

AI assistance in this milestone covered the HTTP handler, status mappings and integration cases. Record your observed test results and retain the conversation in the assessment AI history.

## My Bookings and cancellation

GET /api/bookings/me returns the signed-in user's confirmed and cancelled bookings in newest-first order. The response includes the event, ticket quantity, purchase-time prices, timestamps and a server-calculated cancellable flag. totalPriceMinor is a decimal string in paise to preserve PostgreSQL bigint precision.

POST /api/bookings/:id/cancel requires the owner's bearer token. A successful request returns 200. A repeat request or a started event returns 409; missing bookings and bookings belonging to someone else return 404. The transaction locks the event first and then the booking, checks the clock and restores seats atomically. No new dependencies or migrations are required. AI-assisted implementation and tests for these endpoints belong in the assessment AI history.

## Customer web app (local demo)

The React/Vite/Tailwind client is under apps/web. Its dev server proxies /api to the local API on port 3000. From the repository root, start Docker Desktop and run the following in **PowerShell**:

```powershell
docker compose up -d --wait db
$env:DATABASE_URL = "postgresql://tickets:tickets_local@127.0.0.1:55432/tickets_test"
$env:JWT_SECRET = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
npm run migrate
node db/seed-demo.ts
npm start
```

Keep the API running. In another PowerShell window at the repository root:

```powershell
npm --prefix apps/web install
npm --prefix apps/web test
npm --prefix apps/web run build
npm --prefix apps/web run dev
```

Open http://127.0.0.1:5173. Create an account, filter events, select a quantity, book and cancel under My Bookings. Reloading the page clears the in-memory token and requires a fresh login. No real payment is collected. Demo fixtures use unique DEMO- codes; running the seed again preserves seat counts. The artwork is original CSS. This is the customer UI; admin screens and production hosting are separate milestones. Commit the frontend package-lock.json after installation and preserve this AI session for the assessment.

## Admin console

To enable a local demo admin, register a separate account, set DATABASE_URL to your local test/demo database, and run `node db/promote-demo-admin.ts your-demo-email@example.com` from the repository root. Sign out and sign back in. Choose **Manage events** to create or edit upcoming events, add inventory and archive events. Keep your original customer account for permission tests.

PUT /api/events/:id accepts editable event fields. Inventory is adjusted separately through POST /api/events/:id/add-seats. Archiving uses DELETE /api/events/:id and preserves booking history and the event code. Archiving future events or changing the start time with confirmed tickets returns 409. Price changes apply to future purchases. Customer accounts cannot perform these mutations.

## Browser verification and submission screenshots

Keep the local API and Vite frontend running on ports 3000 and 5173. Use the same local tickets_test database for the app and the test. From a third PowerShell window at the project root:

```powershell
npm --prefix tests/browser install
npm --prefix tests/browser run install:browser
npm --prefix tests/browser test
```

The test uses a new demo user and a uniquely named event, then removes its own fixtures. Chromium registers, searches, books two tickets, checks the saved ₹500 total, sees stock decrease from five to three, cancels and checks that all five seats return. On success, review the three application screenshots under docs/screenshots/ and the generated HTML test report under docs/test-report/browser/. Open the report with `npm --prefix tests/browser run report`. Include the reviewed screenshots and actual test results in the final submission. AI helped draft this browser test; preserve the related conversation in the assessment AI history.
