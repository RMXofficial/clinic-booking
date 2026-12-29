# OWASP Top 10 (2025): what was checked

Checked on 29 December 2026 on this code, by running the tests named below with `npm test` and `npm run test:e2e`. All of them passed. This is a self-review of a demonstration project, not an independent penetration test.

"Pass" means the listed checks passed. "Partly" means something that belongs to the item is missing; the last column says what.

| Item | What was checked | Evidence | Result | Known gaps |
| --- | --- | --- | --- | --- |
| **A01 Broken access control** | Private routes without a session; another patient's visit; another doctor's visit; wrong roles; row-level security in plain SQL; requests from another site (CSRF); open redirect after sign-in | `access.test.ts`, `requests.test.ts` "cross-site requests", `safe-path.test.ts`, `staff.spec.ts` | Pass | The app names its own role to the database, so the policies do not protect against someone who controls the web server |
| **A02 Security misconfiguration** | Security headers on pages and API; no `x-powered-by`; public address refuses http and the example secrets; no error details in answers | `site.spec.ts` "security headers", `security.test.ts` "configuration", `requests.test.ts` "plain 500" | Pass | HTTPS itself was not tested, since nothing is deployed |
| **A03 Software supply chain failures** | Six runtime dependencies, lock file, `npm ci`, `npm audit` in CI | `npm audit`: 0 vulnerabilities on the date above | Partly | GitHub Actions and base images are pinned by version, not by digest; no automatic updates |
| **A04 Cryptographic failures** | Passwords with scrypt (N=2^17, r=8, p=1) and a salt; session tokens stored as SHA-256; `HttpOnly`, `SameSite`, and on https `Secure` with `__Host-` | `security.test.ts` "password hashing", `auth.test.ts` "sessions" | Partly | Visit reasons are not encrypted in the database, and backups are not encrypted |
| **A05 Injection** | SQL in ids, dates and text; HTML in text; a NUL character; every query uses parameters; policy without `unsafe-inline` | `requests.test.ts` "wrong input", `site.spec.ts` | Pass | |
| **A06 Insecure design** | 20 parallel bookings; overlapping inserts straight into the database; price and patient taken from the request; expired holds; cancel and pay at the same moment | `booking.test.ts`, `payments.test.ts`, `access.test.ts` | Pass | One person can hold many times for 15 minutes without paying |
| **A07 Authentication failures** | Sixth attempt after five failures; parallel guesses; same answer for unknown e-mails; new session on every login; logout and expiry on the server | `auth.test.ts` | Partly | No second factor, no forgotten password, no check against leaked passwords. Registration says when an e-mail is taken. Someone can lock another person out for 15 minutes |
| **A08 Software or data integrity failures** | Forged, changed, old and unsigned webhooks; wrong amount; the same event five times at once; damaged backup file | `payments.test.ts`, `security.test.ts` "webhook signature", `backup.test.ts` | Pass | The backup checksum finds damage, not a deliberate change |
| **A09 Logging and alerting failures** | One JSON line per request with an id; failed and blocked logins and bad signatures are logged; no e-mail, password or token in the log; audit table | `requests.test.ts` "failures and logging" | Partly | Nobody is alerted. That needs a service such as Sentry |
| **A10 Mishandling of exceptional conditions** | Database error, payment provider down, broken JSON, body too large, deadlock retry, all-or-nothing transactions | `requests.test.ts`, `payments.test.ts` "provider is down", `booking.test.ts` | Pass | A webhook that fails three times is not sent again; a real provider retries for days |

## Does the double-booking test really test something?

As a check, the exclusion constraint for doctors was removed for one run. With only the check in code left, 10 of the 20 parallel requests got the same time, and both concurrency tests failed. With the constraint back, one request wins.
