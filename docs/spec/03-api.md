# 3. API

JSON under `/api`. Errors are `{ "error": { "code", "message", "fields?" }, "requestId" }`. Every response carries `x-request-id`.

| # | Method and path | Who | Success | Specific errors |
| --- | --- | --- | --- | --- |
| 1 | `POST /auth/register` `{email, password, fullName, phone}` | anyone | 201, signs in | 409 `email_taken` |
| 2 | `POST /auth/login` `{email, password}` | anyone | 200, sets cookie | 401 `bad_credentials`, 429 `too_many_attempts` |
| 3 | `POST /auth/logout` | anyone | 204 | |
| 4 | `GET /me` | signed in | 200 | |
| 5 | `GET /doctors` | anyone | 200 | |
| 6 | `GET /doctors/:id/slots?date=YYYY-MM-DD` | anyone | 200 | 404 |
| 7 | `GET /doctors/:id/working-hours` | anyone | 200 | 404 |
| 8 | `PUT /doctors/:id/working-hours` `{hours: [{weekday, startMinute, endMinute}]}` | admin | 200 `{hours, outsideHours}` | 404, 409 `changed_meanwhile`, 422 on overlap |
| 9 | `POST /appointments` `{doctorId, startsAt, reason}` | patient | 201 | 404, 409 `slot_taken`, 409 `patient_busy`, 422 `not_a_slot` |
| 10 | `GET /appointments?from=&to=` (optional dates) | signed in | 200, scoped by role | |
| 11 | `GET /appointments/:id` | owner, its doctor, admin | 200 | 404 for anyone else |
| 12 | `POST /appointments/:id/cancel` | owner, admin | 200 | 404, 409 `not_cancellable` |
| 13 | `POST /appointments/:id/payment` | owner | 200 `{checkoutUrl}` | 404, 409 `not_payable`, 502 `provider_unavailable` |
| 14 | `POST /webhooks/payments` | provider | 200 `{duplicate}` | 400 `bad_signature`, 422 `mismatch` |
| 15 | `GET /health` | anyone | 200 or 503 | |

An appointment's `status` is `pending_payment`, `confirmed`, `cancelled` or `expired` (an unpaid hold that ran out and is not cleaned up yet).

## Common errors

| Status | When |
| --- | --- |
| 400 | body is not JSON |
| 401 | not signed in |
| 403 | wrong role, or the request comes from another origin |
| 404 | does not exist, or belongs to someone else (the two look the same) |
| 413 / 415 | body over 16 KB / not `application/json` |
| 422 | validation failed, `fields` says where |
| 500 | unexpected; details only in the log, under the request id |

## Sessions and CSRF

The cookie holds 32 random bytes; the database holds only their hash. It is `HttpOnly`, `SameSite=Lax`, lasts 8 hours, and is `Secure` with the `__Host-` prefix when the app runs on https. Every `POST` and `PUT` except the webhook must carry an `Origin` header equal to `APP_ORIGIN`.

## Login limit

Five failed attempts per e-mail address in 15 minutes, then 429, even with the right password. Behind a trusted proxy (`TRUST_PROXY=1`) there is also a limit of 30 per client address.

## Payment

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as App
  participant P as Fake provider
  B->>A: POST /appointments
  A-->>B: 201, pending_payment, held 15 min
  B->>A: POST /appointments/:id/payment
  A->>P: create checkout (reference = payment id)
  P-->>A: checkout URL
  B->>P: opens checkout, chooses Pay or Decline
  P->>A: POST /webhooks/payments, signed
  A->>A: check signature, age, event id, amount
  A-->>P: 200
  P-->>B: redirect to /appointments
```

Signature header: `payment-signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">`. Older than 5 minutes is refused. The event body is `{id, type, data: {reference, amountCents, currency}}` with type `payment.succeeded` or `payment.failed`.
