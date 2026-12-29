# Clinic Booking

> **Note:** this is a demonstration project, built for my portfolio to show how I take an application from a written specification to tested code. It is not a real product. The clinic, its doctors, its patients and all data are fictional.

Online booking for one clinic. A patient picks a doctor and a free time, pays, and gets a confirmed visit. The doctor sees the schedule, and the administrator changes working hours. A doctor can never have two overlapping visits, because the database itself refuses them.

The [specification](docs/spec) was written and committed before the code. The code was written with an AI coding agent working from that specification and the rules in [CLAUDE.md](CLAUDE.md).

**Stack:** Next.js (App Router), TypeScript strict, PostgreSQL with row-level security, zod, Luxon, Vitest, Playwright.

![Choosing a day and a time](docs/screenshots/booking-desktop.png)

| Doctor's schedule | On a phone |
| --- | --- |
| ![A doctor's schedule](docs/screenshots/doctor-schedule-desktop.png) | <img src="docs/screenshots/home-phone.png" width="240" alt="Doctors and their next free times on a phone"> |

More pictures: [docs/screenshots](docs/screenshots). They are taken from the running app by `tests/e2e/screenshots.spec.ts`.

## Quick start

Needs Node.js 24.2 or newer. No account, no Docker and no installed database: `npm install` brings a PostgreSQL server for development.

```sh
npm install
cp .env.example .env
npm run dev
```

Open http://127.0.0.1:4340 (use this address, not `localhost`: the app checks where requests come from). The first start creates the database in `.data/` and fills it with demo data. The payment page on port 4341 is a fake; it asks for no card.

### Demo logins

| E-mail | Role |
| --- | --- |
| `mila@patients.test` | patient |
| `dr.petrov@linden.test` | doctor |
| `admin@linden.test` | administrator |

The password for all of them is `linden-demo-2027`. They are for local demos only.

### Other commands

```sh
npm run typecheck
npm test                          # unit and API tests, with their own temporary PostgreSQL
npm run build && npm start        # production build, same address
npx playwright install chromium   # once
npm run test:e2e                  # in a browser, against the production build
npm run db:backup                 # see docs/operations.md, also for Docker
```

## Architecture

```mermaid
flowchart LR
  browser[Browser] --> pages[Pages<br/>server components]
  browser -->|JSON| api[API routes<br/>origin, session, role, zod]
  pages --> services[Services<br/>src/server]
  api --> services
  services -->|one transaction per action,<br/>role and user id set| db[(PostgreSQL<br/>policies and constraints)]
  services -->|create checkout| provider[Fake payment provider<br/>separate process]
  browser -->|pay or decline| provider
  provider -->|signed webhook| api
```

| Path | Contents |
| --- | --- |
| `docs/spec/` | requirements, data model with ER diagram, API, tasks |
| `db/migrations/` | tables, constraints, row-level security |
| `src/lib/` | pure functions: time, slots, input schemas |
| `src/server/` | sign-in, booking, payments, database access |
| `src/app/`, `src/components/` | pages, API routes, forms |
| `fake-provider/` | the stand-in for a payment company |
| `scripts/` | local stack, migrate, seed, backup, restore |
| `phase1-todo/` | a separate small app in plain JavaScript |

## Design decisions

- **The database prevents double booking.** An exclusion constraint compares time ranges, so partly overlapping visits are refused too. The check in code exists only for a friendly message.
- **PostgreSQL instead of Supabase.** Supabase needs an account. Its main lesson, row-level security, is a PostgreSQL feature and works here on a real local server. The web app connects with a role that cannot bypass the policies. [More on this choice](docs/spec/02-data-model.md).
- **Access is checked twice**, in the route and in the database. A query that forgets its `WHERE` still returns only the caller's rows.
- **Only the signed webhook confirms a visit.** Returning from the payment page proves nothing. Each event is stored in the same transaction as its effect, so a repeat does nothing.
- **Time zones.** Visits are stored as instants, working hours as local time. Slots are counted in real minutes, so the days when clocks change come out right. The tests cover both changes in 2027.
- **Small hand-written sign-in**, to show how sessions work. A real product should use a maintained library or service.

## What is tested

| Kind | Covers |
| --- | --- |
| Unit | slots and clock changes, password hashing, webhook signatures, settings, redirects |
| API, real PostgreSQL | roles on every route, row-level security in plain SQL, 20 parallel bookings, payments, login limit, wrong input, backup and restore |
| End to end, 1280 px and 375 px | register, sign in, book, pay, decline, cancel, schedule, working hours, keyboard use, accessibility (axe), no console errors |

Last local run, 29 December 2026: 7 phase 1 tests, 104 unit and API tests and 26 browser tests, all passed.

Results for each OWASP Top 10 item: [docs/owasp-top-10.md](docs/owasp-top-10.md).

## Roadmap phases

The project follows the "Agentic Engineer" path of a learning roadmap.

| Phase | Where | State |
| --- | --- | --- |
| 1. HTML, CSS, JavaScript | [phase1-todo](phase1-todo) | Works and is tested. The roadmap wants it written by hand without AI; **this is a reference version, not that exercise** |
| 2. Backend, API, database | [data model](docs/spec/02-data-model.md), [API](docs/spec/03-api.md), `src/app/api`, `db/migrations` | Done: 15 endpoints, tried with wrong input too |
| 3. Login, Git, hosting | `src/server/auth.ts`, `src/server/http.ts` | Login and three roles done. No hosting or domain |
| 4. Next.js, Claude Code, SDD | [docs/spec](docs/spec), [CLAUDE.md](CLAUDE.md), `src` | Done, except Supabase (replaced) and real users |
| 5. Tests, security, production | `tests`, [OWASP](docs/owasp-top-10.md), [operations](docs/operations.md), `.github/workflows` | Tests, checklist, CI, backup, health and logs done. No automatic deployment |

## Not done / needs a real client

- No deployment, domain, https or automatic delivery of new versions. CI tests and builds only.
- Nobody uses it. The roadmap asks for at least three real users.
- No real payments or refunds. A refund is only marked as due.
- No error alerts (Sentry or similar) and no scheduled backups.
- Working with several agents at once, which the roadmap also teaches, is not shown here.

## Limits

- No forgotten password, sign-in with Google, e-mail or SMS.
- No holidays or one-off absences; only weekly hours.
- Lists show at most 500 visits and have no pages.
- A patient can hold several times for 15 minutes without paying.
- The limit on failed logins lets someone lock another person's account for 15 minutes.
- Registration has no rate limit, and each password hash needs 128 MB of memory for a moment. Put a limit in the proxy before opening it to the public.
- The fake provider keeps checkouts in memory. After a restart, start the payment again from "My appointments".
- A real clinic would also need a privacy review, since the reason for a visit is health data.

## License

MIT
