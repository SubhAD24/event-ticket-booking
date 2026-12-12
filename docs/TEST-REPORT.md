# Test report

## 12 December 2026 · assessment ZIP revision

| Suite | Verified |
|---|---:|
| API unit and delivery adapter tests | 11 |
| Frontend unit tests | 2 |
| HTTP and PostgreSQL integration tests | 28 |
| Chromium browser journeys | 3 |
| **Distinct passing tests** | **44** |

The Vite production build passed. Backend and database tests ran on Node 24.24.0 with Vitest 3.2.7 and an isolated PostgreSQL 19 instance. The checked-in dependency lock requests Vitest 5.1.2 and Docker Compose requests PostgreSQL 16. This run used the available workspace dependencies. A clean install with the exact locked versions on Windows remains unverified for this revision.

The new regression initially received two 400 responses to simultaneous empty-body owner requests. After the change it received 200 and 409, with exactly one inventory restoration. The integration suite also checked ownership, the time cutoff, malformed proofs, partial cancellation, OTP replay and full cancellation after a partial one. Chromium checked booking and plain cancellation, mobile password recovery, and the administrator journey. Deliberate provider failures were simulated. Actual carrier delivery and load at scale were not measured.
