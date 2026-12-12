# Assessment verification

| Suite | Passing tests |
|---|---:|
| API unit and delivery adapter | 11 |
| Frontend formatting and filters | 2 |
| HTTP and PostgreSQL integration | 39 |
| Chromium browser journeys | 3 |
| **Total** | **55** |

The production frontend build passed. The Chromium journeys cover customer booking and full cancellation, mobile password recovery, and organiser access and event management. Their captured screens appear in the README. See the [HTML browser report](test-report/verified-tickets/index.html).

## Backend coverage

Run `npm run coverage` with the migrated test database and test environment from the README. Vitest 5.1.2 measured the HTTP/database integration suite against `apps/api/src/**/*.ts` with V8. Standalone Node unit tests, browser tests and React source are outside this coverage measurement.

| Metric | Covered / measured | Percentage |
|---|---:|---:|
| Lines | 369 / 513 | 71.92% |
| Branches | 191 / 342 | 55.84% |
| Functions | 74 / 95 | 77.89% |
| Statements | 388 / 567 | 68.43% |

## Regression evidence

- Fifty simultaneous one-seat purchases against ten seats yielded ten successes, forty conflicts and zero seats left.
- Concurrent archive and purchase requests produced a valid serial outcome. A price edit through the admin API kept the first buyer’s ₹500 snapshot and charged the second buyer ₹700.
- An actual event row lock exceeded the three-second lock timeout. The HTTP response was 503 with the expected error code and inventory was intact. Separate tests injected both database timeout codes and verified the request ID and Retry-After header.
- The idle-connection regression exercised the pool error listener and then executed a real query. A database service restart was outside this check.
- Concurrent bare owner cancellations restored seats once. Malformed verification payloads, another user’s booking, expired codes and partial cancellation are also covered.

Verification used Node 24.24.0, PostgreSQL 16.16, node-pg-migrate 9.0.1 and Chromium on Linux. SMS and email provider responses were simulated. Manual keyboard and assistive-technology testing remain outstanding.
