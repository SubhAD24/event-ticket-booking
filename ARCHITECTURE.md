# Event Ticket Booking System
## Architecture and delivery brief for the Incubyte apprenticeship assessment

**Decision.** Ship a React and Tailwind single-page application, one stateless Express and TypeScript API, and one PostgreSQL database. Keep identity, event management and booking as separate modules inside the API. Use server-owned Zod contracts, thin pg data-access functions and pure booking rules. Booking and seat inventory belong in the same database transaction. The first demonstration should be two customers competing for the last seat and seeing a trustworthy result.

**Product promise.** A fan can discover an upcoming event, see its price, book an exact quantity and understand whether it was confirmed. An organiser can maintain the catalogue and add inventory. A returning customer can see the price they actually booked at and cancel before the event starts.

## System boundaries

| Component | Owns | Change example |
|---|---|---|
| React, Vite, Tailwind | Discovery, booking form, booking history, admin, loading and failure states. Use native HTML forms, links and buttons. | Changing the visual design leaves ticket rules intact. |
| Identity module | Registration, login, password hashing, token verification and role checks. Public registration always creates a customer. Seed the local demo admin explicitly. | A different login screen still uses the same API. |
| Events module | Event fields, admin changes, upcoming catalogue, search and pagination. | Adding a filter changes one query and its tests. |
| Bookings module | Quantity validation, booking, cancellation, price snapshots and transaction boundaries. | Changing a cancellation rule changes one operation and its tests. |
| PostgreSQL | Durable users, events and bookings, constraints, indexes and row-level coordination. | Starting a second API process preserves seat correctness. |

## Feature layout and change guide

| Path | Responsibility |
|---|---|
| `apps/web/src/features/{identity,events,bookings,admin}/` | Screens, forms and API calls grouped by user task. |
| `apps/api/src/{identity,events,bookings}/*.schema.ts` | Each feature owns its Zod input schemas and inferred types. The web app keeps the few wire types it consumes beside its API client. Verify those shapes with HTTP contract tests. |
| `apps/api/src/identity/` | Routes, authentication and role checks. |
| `apps/api/src/events/` | Routes and use cases for catalogue queries and admin mutations. |
| `apps/api/src/bookings/` | Sibling files: `booking.routes.ts`, `bookTickets.ts`, `cancelBooking.ts`, `booking.rules.ts` and their tests. |
| `apps/api/src/db/withTransaction.ts` | Check out one pg client, begin, run the callback, commit on success, roll back on failure and release in finally. Discard a broken connection. |
| `db/migrations/`, `docs/adr/`, `prompts/` | Versioned schema, decision records and assessment AI history. |

Trace a request from route → Zod input → use case → feature-local pg function. Put parameterised SQL in `events.repo.ts` and `bookings.repo.ts`. Operations such as `lockEventById(tx, id)`, `decrementSeats(tx, id, quantity)` and `insertBooking(tx, input)` take the same checked-out PoolClient. The use case owns commit scope. A repository function cannot begin or commit its own transaction. Keep business rules free of pg and test the orchestration against PostgreSQL.

The API owns runtime validation. Parse a booking body as a strict object with one positive integer ticket count. Reject unknown fields. Parse query strings at the HTTP boundary and enforce ordered ranges. The browser can use native field checks for immediate feedback.

Keep `booking.rules.ts` pure. For example, `canCancel(status, startsAt, now)` returns true only for a confirmed booking when now is strictly before the start. Test before, at and after the boundary with explicit instants. The use case supplies authoritative values after locking. HTTP responses, SQL and clock reads belong outside the rule.

## Data model

| Table | Important fields and constraints |
|---|---|
| users | id, unique normalised email, password_hash, role restricted to customer or admin, created_at |
| events | id, unique normalised event_code, name, venue, category, starts_at with time zone, ticket_price_minor, seats_available, archived_at. Price and seats have non-negative checks. |
| bookings | id, user_id and event_id foreign keys, ticket_count greater than zero, unit_price_minor at purchase, total_price_minor, booked_at, confirmed/cancelled status, cancelled_at. Enforce total = quantity × snapshot price. |

Use integer paise and INR as an explicit single-currency demo assumption. Bound numeric inputs and choose column sizes that accommodate totals. Store instants in UTC, accept ISO timestamps with offsets, and label the displayed time zone. Define filter ranges in the API contract. Index upcoming active events by (starts_at, id) and booking history by (user_id, booked_at, id). Apply more indexes only after inspecting a slow query. Use deterministic pagination and bound page size.

Canonicalise email by trimming surrounding whitespace and lowercasing. Trim event codes, restrict to ASCII letters, digits and hyphens, then uppercase before storage. Enforce global uniqueness across live and archived rows.

## Authentication and baseline configuration

Hash passwords with Argon2id, using a fresh library-generated salt and an initial profile of 19 MiB memory, two iterations and one lane. Issue a one-hour HS256 JWT, pin the verification algorithm, validate expiry, issuer and audience, and obtain the signing secret from the environment (at least 32 random bytes). The implemented portals keep the bearer token in localStorage under separate customer and admin keys. Reloading restores an unexpired session. Same-origin scripts can access the token. Sign-out removes it.

Use Helmet, restrict CORS to the configured frontend origin, apply express-rate-limit to registration and login, and return 429 when limited. Validate env with Zod at startup, including database URL, frontend origin, signing configuration and pool settings. Redact credentials and authorization headers from logs. A process-local rate limiter suits the initial single API instance; coordinate limits before scaling replicas.

## API contract

All event and booking endpoints require login. Admin mutations also require the admin role. Derive the user from the verified token. Never trust a role, user ID or total price supplied by the browser.

| Method and route | Behaviour |
|---|---|
| POST /api/auth/register and POST /api/auth/login | Register a customer or authenticate and issue a token. |
| POST /api/events | Admin creates an event and initial inventory. Reject a conflicting code. |
| GET /api/events | List upcoming, unarchived events. |
| GET /api/events/search | Combine optional name, venue, category, date range and price range filters. Apply the same upcoming and visibility rules as the catalogue. |
| PUT /api/events/:id | Admin updates descriptive fields, code, price or start time. Keep inventory changes in the dedicated operation. Reject duplicate codes. |
| DELETE /api/events/:id | Admin removes an event from discovery. Proposed policy: return a conflict if future confirmed bookings exist; otherwise archive and preserve historical references. Document and test this interpretation of deletion. |
| POST /api/events/:id/book | Accept tickets as a positive whole number. Create a confirmed booking and decrement inventory together. |
| POST /api/events/:id/add-seats | Admin adds a positive whole number to inventory using an atomic increment. |
| GET /api/bookings/me | Return only the caller’s bookings, including cancelled records and booked totals. |
| POST /api/bookings/:id/cancel | Only the booking owner can cancel a confirmed booking before the start time. Restore seats exactly once. |

Use stable error codes with human-readable messages. For example, INSUFFICIENT_SEATS tells the React client to refresh availability and preserve the user's selection for correction. Use 400 for malformed input, 401 for missing or invalid authentication, 403 for missing admin rights, 404 for absent or another user's private booking, and 409 for state conflicts. Validate all inputs on the server. Do not write tokens or passwords to logs.

### Read model and HTTP responses

Both catalogue routes call `listUpcomingEvents(filters, pagination)` with the same parameterised predicate. Capture one server instant for the response. Apply archive visibility, future start, case-insensitive name and venue matching, category equality, inclusive price bounds and a half-open date range. Use offset pagination ordered by (starts_at, id), default page 1 and pageSize 20, maximum 100. Return `{items, page, pageSize, total, serverTime}`. Compute count and items from the same filtered snapshot, including for an empty page.

Return `soldOut` from available seats == 0 and `bookable` from active, future and available. Return `cancellable` on the owner's confirmed bookings before start. React renders these flags; refresh on focus, after mutations, on conflicts and at the start boundary while the page is visible. Schedule the boundary refresh using the difference between startsAt and serverTime. The server always makes the final decision under lock.

One Express error handler emits e.g. `{"error":{"code":"EVENT_HAS_ACTIVE_BOOKINGS","message":"This event has confirmed tickets. It cannot be deleted before it starts.","requestId":"…"}}`. The admin panel displays this message and explains the restriction before deletion. Successful archive returns 204. The README must prominently document the 409 policy, permanent reservation of archived codes, and identical 404 responses for missing and other users’ bookings. Role violations on admin routes return 403.

Accept a price change with existing bookings; only new bookings use the new price. Require a future start time when creating or rescheduling an event. As a design choice reject rescheduling after the event has started or while confirmed tickets exist (409). Edits to other fields can leave an existing start time unchanged. Document this alongside the archive policy.

## Inventory transactions

Use READ COMMITTED and one checked-out client. After BEGIN, set transaction-local lock_timeout to 3s and statement_timeout to 5s. These bound individual waits/statements; pool acquisition has its own deadline. Roll back failed work and release the client. Translate known transient contention/timeouts to 503 with a request ID; keep business conflicts at 409. Return success only after commit.

1. **Book.** Validate quantity and lock the event by ID using SELECT FOR UPDATE. After acquiring the lock, issue a separate `SELECT clock_timestamp()` on that client. Use this instant for eligibility and booked_at. Reject archived, started or understocked events. Decrement available seats and insert the booking with its price snapshot atomically.
2. **Cancel.** Look up the owner's immutable event ID, lock the event first, then lock and re-read the booking. Sample the clock after acquiring both locks. Validate ownership, status and the start cutoff, mark cancelled and restore seats together. A second cancellation returns 409.
3. **Archive.** Lock the event, sample time and check for confirmed bookings before archiving. Use the same event lock for seat additions and admin edits. Keep each transaction short.
4. **Ambiguous outcome.** Disable repeated clicks while pending and never automatically replay a booking POST. If the response is lost, show “We couldn’t confirm the result. Check My Bookings before trying again.” This reduces accidental resubmission; independent valid POSTs can still create distinct bookings.

## Architecture decision records

| Planned file in docs/adr/ | Decision | Verification |
|---|---|---|
| 001-seat-inventory-locking.md | All writers lock the event first. Use clock_timestamp() in a separate statement after acquiring required locks. PostgreSQL now() is fixed at transaction start. Eligibility is decided at the post-lock sample. | Hold the event lock across the start cutoff; release within lock_timeout and verify the waiting request fails without changing seats. |
| 002-event-archival.md | Archive and preserve history and the globally unique code. Reject deletion of a future event with confirmed bookings to protect the customer's ticket and cancellation path. | Test 204, 409, retained history and the race with booking. |
| 003-raw-pg.md | Use pg and thin feature-specific SQL functions. These operations need visible lock order and transaction boundaries. The use case coordinates writes and pure functions decide the rules. | Exercise SQL and rollbacks on a real database; test time and quantity rules without infrastructure. |

## Experience and Google Stitch design brief

**Visual direction.** A nighttime venue, editorial event photography, deep ink background, warm ivory text, one electric accent, large date numerals and a gently layered ticket motif. Spend the motion budget on one memorable moment: the ticket settles into view after the API confirms the booking.

| Screen | Essential design behaviour |
|---|---|
| Register and log in | Clear labels, visible validation, password-manager-friendly fields, keyboard focus. |
| Discover | Show upcoming dates and prices immediately. Keep applied filters in the URL. Support loading, no matches, clear filters and retry. |
| Event and booking | Show venue, local date and time, price, remaining availability, quantity and total. Disable booking for sold-out or started events. Announce confirmation or conflict accessibly. |
| My Bookings | Show confirmed and cancelled state in text, booked total, quantity and eligible cancellation. Confirm the action and refresh after success. |
| Admin | Form-based create/edit, seat addition and deletion with validation, duplicate-code and active-booking messages. Mobile forms remain usable. |

**Paste into Stitch:** Design a responsive event discovery and ticket booking app with a cinematic nighttime venue aesthetic. Create mobile and desktop screens for login, discovery with filters, event booking, My Bookings and admin event management. Give dates, venue, available seats, price and the primary action clear visual priority. Use licensed photography or generated event imagery, warm ivory typography, ink surfaces and an electric blue accent. Show sold-out, started, pending, booking conflict, confirmed and cancelled states. Use a layered ticket for the confirmation and design a static reduced-motion version. Keep controls readable, keyboard accessible and touch friendly. Return reusable components and design tokens.

Implement the screens in React and Tailwind. CSS transforms are sufficient for the ticket effect. If there is time for Three.js, lazy-load one decorative scene when the main page is usable, keep the poster fallback, and skip it with reduced motion. Booking must work with the canvas disabled. Credit assets and record their source or generator in the README. Preserve Stitch prompts with the other assessment AI sessions.

## Proof of craft

| Test | What reviewers can verify |
|---|---|
| Two distinct users compete for one seat | Independent database connections, concurrent requests, one success, one conflict, one booking, zero remaining. |
| Parallel bookings and cancellations | From 10 seats, submit 50 one-ticket requests from distinct customers. Expect 10 confirmations, 40 conflicts and zero remaining. Cancel one booking concurrently twice and confirm exactly one seat returns. |
| Archive and booking race | Run a purchase and archive concurrently on a future event. Either purchase succeeds and archive conflicts, or archive succeeds and purchase is rejected. Check both catalogue endpoints and historical access. |
| Wait across start time | Use two connections and a lock-wait barrier. Release the held event after the cutoff and before timeout. Verify rejection and intact inventory. Test equality separately with a pure rule. |
| API response and deletion policy | Verify server flags, pagination totals, archived-code conflicts, active-booking error text, historical prices and owner-scoped 404s. |
| Failure partway through booking | Force the booking insert to fail in an integration test and verify inventory rolls back. |
| Rules and permissions | Duplicate codes on create and update, invalid quantities, exact start boundary, past events, insufficient seats, forbidden admin actions and cancellation by a different user. |
| Price history | Book at ₹500, change price to ₹700 and verify the old booking still shows ₹500 per ticket. |
| Catalogue and UI | Each filter and a combined query, upcoming pagination, My Bookings ownership, admin mutations and sold-out or started button states. |
| Browser journey | Seed admin and customer, register or log in, find an event, book, cancel and verify restored availability. Test a narrow screen and keyboard-only flow. |

Run pure Vitest unit tests in parallel. Give the Supertest integration suite a dedicated ephemeral database per CI job. Apply migrations once with node-pg-migrate. Use a separate Vitest configuration with `fileParallelism: false`, sequential test cases and a beforeEach hook that verifies the test database identity, truncates the application tables with RESTART IDENTITY CASCADE and reseeds fixtures. Leave the migration ledger intact. Await every request before cleanup. Use a separate database or sequential job for the single Playwright book-then-cancel journey.

Set the pg pool max to 10 per API process initially. With 50 simultaneous requests the remainder queue for a connection. Set a finite acquisition timeout (10s initial test setting) and report timeout failures separately; queuing does not guarantee throughput. Use independent clients for orchestrated races. Run migrations and fixtures outside those races. Record actual command output and timings in the test report.

## Cost, scaling and operation

Serve the built frontend as static assets. Run one API instance and one PostgreSQL database initially. Provide Docker Compose for local PostgreSQL, .env.example, migrations, a repeatable seed and exact README commands. For a hosted demo, use the same database engine, TLS and persistent storage. Track monthly spend against a cap you choose; the local assessment should run without any paid service.

Measure p95 catalogue and booking latency, database pool wait, event lock wait, database errors, booking conflicts and rollback count. Separate expected sold-out conflicts from system failures. Benchmark browsing and a hot-event burst separately. Record hardware, dataset, concurrency, successful booking count and latency before claiming any throughput. The planned concurrency test proves an inventory invariant; it does not measure production capacity.

If browsing slows, inspect the query plan and indexes. If API CPU saturates, add stateless instances within the database connection budget. If one event dominates, keep inventory transactions short and apply bounded admission or backpressure before the database pool is exhausted. Extra API replicas do not remove contention for the final seat. Consider caching catalogue metadata only after measuring read pressure; always verify inventory at booking time.

## Delivery order

1. **10 December:** Fresh repository after receiving the brief, environment, migrations, demo seed, identity and the first failing inventory test. Begin recording AI sessions immediately.
2. **11 December:** Complete backend endpoints and business rules. Demonstrate booking, rollback, cancellation and concurrency against PostgreSQL.
3. **12 December:** Deliver the complete mobile and desktop flows, hook up real API responses, run browser tests. Add visual polish after mandatory functionality works.
4. **13 December:** Test from a clean clone, capture screenshots and test report, complete README and AI records, verify the repository or bundle and submit ahead of the 10 PM deadline. Confirm time zone and destination in the invitation.

**Submission checklist.** New repository; actual commit history; AI co-author on every assisted commit using the brief's trailer format; root prompts/ with complete native exports or allowed public share links for every relevant session, including architecture and design; README with local setup, screenshots and a section titled “My AI Usage”; actual test report; unedited exports of this review and Stitch sessions (with permitted redactions); public GitHub link or verified Git bundle. Deployment is optional.

**Architecture assumptions to document.** INR, general-admission seat counts, no payment collection, stable historical booking prices, soft deletion and the active-booking deletion policy. Idempotency keys are a stretch goal only after mandatory functionality, one Playwright journey and clean-clone verification pass. Deployment follows that check. Three.js comes last. Keep CSS ticket motion and a static reduced-motion state in the baseline. The slide lists 13 December at 10 PM; confirm the submission time zone and destination against the assessment invitation. All capacity and test outcomes here are design targets until measured.

References: PostgreSQL date/time functions (https://www.postgresql.org/docs/current/functions-datetime.html), PostgreSQL transaction isolation (https://www.postgresql.org/docs/current/transaction-iso.html), Vitest file parallelism (https://vitest.dev/config/fileparallelism), OWASP password storage (https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
