# Test report

## Verified ticket changes, 11 December 2026

The updated frontend built successfully with Vite. Four API unit tests, two frontend unit tests, 26 HTTP/PostgreSQL tests and two Chromium journeys passed (34 total). The integration run used an isolated PostgreSQL 19 instance, Node 24 and Vitest 3.2.7. Browser tests used a local outbox with the application and API running. One journey books and cancels two tickets. The other resets a password on a mobile viewport, signs in, and checks horizontal overflow. One-ticket partial cancellation, OTP replay, expiry, five failed guesses, and restoration of exactly one seat were exercised at the integration layer. SMS carrier delivery, real email delivery and frame-rate benchmarks remain unverified.

## Earlier Windows baseline

Results below combine separate observed runs before the verified ticket changes.

| Suite | Command | Observed result |
|---|---|---|
| Booking and password unit tests | npm test | 4 passed in the development workspace |
| UI formatting and filter unit tests | npm --prefix apps/web test | 2 passed in the development workspace |
| HTTP and PostgreSQL integration | npm run test:db | 23 passed across 3 files on Windows; 2.87 seconds |
| Chromium customer journey | npm --prefix tests/browser test | 1 passed on Windows; 2.0 seconds |

The Windows runs used Node.js 24.14.1, PostgreSQL 16 in Docker and Vitest 5.1.2 for integration. The integration count comprises 17 event and booking cases, 5 registration/login cases and 1 last-seat race. Cases exercise duplicate event codes, customer and admin permissions, search, price snapshots, inventory restoration, and archival with active tickets.

Chromium registered a fresh customer, booked two tickets for ₹500, verified the remaining inventory fell from five to three, cancelled and verified five seats were available again. The test attached screenshots to its [HTML report](test-report/browser/index.html).

The last-seat race verifies a correctness rule. Capacity under sustained load, cross-browser compatibility and automated accessibility coverage were not measured in these runs.

Windows verification — 11 December 2026, commit bcab5b8. Across separate runs, 42 distinct tests passed: 4 inventory and password tests, 2 frontend tests, 26 PostgreSQL integration tests, 8 delivery tests, and 2 Chromium browser tests. The production frontend build passed. The browser tests verified booking, cancellation with an on-screen demo code, seat restoration, and password recovery. SMS provider responses were simulated. Actual handset delivery remains unverified.
