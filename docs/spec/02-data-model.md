# 2. Data model and technical plan

## Stack

Next.js App Router with TypeScript strict; PostgreSQL through `pg` with plain SQL; zod for input; Luxon for time zones; Vitest and Playwright.

**Why not Supabase.** It needs an account or a large local stack. The parts that matter here are PostgreSQL and row-level security, so the app uses PostgreSQL directly. In development a real server is started from the `embedded-postgres` npm package; anywhere else, set two connection URLs. SQLite was rejected because it has neither row-level security nor exclusion constraints. PGlite was rejected because it has a single connection, so a concurrency test on it would prove little.

## Entities

```mermaid
erDiagram
  users ||--o| patients : "is"
  users ||--o| doctors : "is"
  users ||--o{ sessions : has
  doctors ||--o{ working_hours : has
  doctors ||--o{ appointments : sees
  patients ||--o{ appointments : books
  appointments ||--o{ payments : "paid by"
  users {
    uuid id PK
    text email UK "unique, lower case"
    text password_hash "scrypt"
    text role "patient, doctor, admin"
  }
  patients {
    uuid id PK, FK
    text full_name
    text phone
  }
  doctors {
    uuid id PK, FK
    text display_name
    text specialty
    int slot_minutes
    int price_cents
  }
  sessions {
    text token_hash PK "SHA-256 of the cookie"
    uuid user_id FK
    timestamptz expires_at
  }
  working_hours {
    uuid doctor_id FK
    int weekday "1 Monday to 7 Sunday"
    int start_minute "local, from midnight"
    int end_minute
  }
  appointments {
    uuid id PK
    uuid doctor_id FK
    uuid patient_id FK
    timestamptz starts_at
    timestamptz ends_at
    text status "pending_payment, confirmed, cancelled"
    timestamptz hold_expires_at
    int price_cents "copied at booking"
    text reason
  }
  payments {
    uuid id PK
    uuid appointment_id FK
    int amount_cents
    text status "pending, paid, failed, refund_due"
  }
  webhook_events {
    text id PK "provider's event id"
    text type
  }
  login_attempts {
    text key "hash of e-mail or address"
    timestamptz at
  }
  audit_log {
    uuid actor_id
    text action
    text entity_id
  }
```

## Rules kept by the database

| Rule | How |
| --- | --- |
| No overlapping appointments for a doctor | `EXCLUDE USING gist (doctor_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status <> 'cancelled')` |
| The same for a patient | a second exclusion constraint on `patient_id` |
| No overlapping working hours in one day | exclusion constraint on `int4range` |
| One open or paid payment per appointment | partial unique index |
| A webhook event is applied once | primary key on `webhook_events.id`, same transaction as its effect |
| Cancelling a paid appointment makes a refund due | trigger |
| Who sees and writes which row | row-level security, below |

Ranges are half-open, so 09:00-09:30 and 09:30-10:00 do not overlap.

## Row-level security

The web app connects as `clinic_app`, which owns nothing and cannot bypass the policies. Each transaction sets `app.user_id` and `app.role`. With nothing set, private tables return no rows.

| Table | patient | doctor | admin | system |
| --- | --- | --- | --- | --- |
| users, sessions, login_attempts | - | - | - | all |
| patients | own | those with an appointment | read | read, insert |
| doctors, working_hours | read | read | read; write hours | read |
| appointments | read own, insert own unpaid, set own to cancelled | read own | read, cancel | read, update |
| payments | read own, insert own pending | - | read | read, update |
| webhook_events | - | - | - | all |
| audit_log | insert | insert | insert | insert |

The audit log has no reader in the app; the owner reads it with SQL. `system` is used only for sign-in, registration, sessions, the signed-in user's own profile and the webhook. Two functions run with the owner's rights: `busy_ranges` returns occupied times without saying whose, and `release_expired_holds` cancels expired holds.

This protects against a forgotten `WHERE` in a query. It does not protect against someone who fully controls the web server, who could set any role.

## Time

- Appointments are instants (`timestamptz`). Working hours are local wall-clock minutes.
- For a date, opening and closing times are converted to instants in the clinic's zone, then divided into slots of real minutes. A shift across the spring change is therefore an hour shorter, and in autumn an hour longer.
- An opening time that does not exist (spring gap) moves forward by the gap. An ambiguous one (autumn) means the first occurrence.
