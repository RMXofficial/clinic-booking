# Operations

Nothing is deployed. These notes cover what exists and was tried on a local machine.

## Settings

All settings are in `.env.example`. On a public address the app answers no request while it is set to http or to a `dev-only` secret.

## Docker

```sh
cat > .env.docker <<END
ADMIN_DB_PASSWORD=$(openssl rand -hex 24)
APP_DB_PASSWORD=$(openssl rand -hex 24)
PAYMENT_API_KEY=$(openssl rand -hex 32)
PAYMENT_WEBHOOK_SECRET=$(openssl rand -hex 32)
END
docker compose --env-file .env.docker up --build
```

The clinic is then on http://127.0.0.1:4340. `setup` runs the migrations and adds the demo data once. The app container has no owner's password.

For real use, leave out `seed.ts` and the fake provider, put the app behind an https proxy, and set `APP_ORIGIN` and `TRUST_PROXY=1`.

## Backup and restore

```sh
npm run db:backup                                  # writes backups/clinic-<time>.json.gz
DATABASE_ADMIN_URL=postgres://.../new_database npm run db:restore -- backups/<file>
```

- The backup is one consistent snapshot, taken while the app runs.
- Restore creates the database if it is missing, runs the migrations and refuses to touch a database that has rows. To go live on the restored data, point both URLs at the new database.
- Sessions are not in the file, so everybody signs in again.
- The file holds personal data and password hashes. It is readable only by its owner and ignored by Git. Encrypt it before it leaves the machine.
- It is held in memory while it is written, which suits one clinic. For a large database use `pg_dump` or the provider's point-in-time recovery.
- `tests/api/backup.test.ts` restores into a new database and compares every row.

There is no schedule. A backup that nobody runs is not a backup, so production needs a daily job and a regular restore test.

## Health and logs

- `GET /api/health` answers 200, or 503 when the database cannot be reached.
- Logs are JSON lines on standard output, errors on standard error. Every API answer has an `x-request-id`; a patient can read it out and `grep` finds the request.

```json
{"time":"2027-01-04T08:00:00.000Z","level":"info","event":"request","requestId":"...","method":"POST","path":"/api/appointments","status":409,"ms":12,"userId":"..."}
```

(The line above shows the format; its values are invented.)

Events worth an alert: `unhandled_error`, `page_error`, `payment_provider_failed`, `webhook_mismatch`, `webhook_bad_signature`, many `login_blocked`.

## Going back to an earlier version

Start the previous image. Migrations are append-only and must keep working with the version before them, so the database stays as it is.
