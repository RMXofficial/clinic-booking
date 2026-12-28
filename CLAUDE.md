# Project rules

Online booking for one fictional clinic. Next.js (App Router), TypeScript strict, PostgreSQL.

## Workflow

1. `docs/spec/` is the source of truth. If a change alters behaviour, change the spec in the same commit.
2. Take one task from `docs/spec/04-tasks.md` at a time. Propose the approach, then write the code.
3. Before saying a task is done, run `npm run typecheck && npm test && npm run build && npm run test:e2e`.
4. Small commits with a message that says what changed and why.

## Rules that must hold

- **Never trust the browser.** Every route validates its input with zod and derives the user from the session, never from the body.
- **Roles are checked on the server** by `route()` in `src/server/http.ts`, and again by row-level security. Never connect the web app with the admin database URL.
- **No double booking.** The exclusion constraints on `appointments` are the guarantee. Never replace them with a check in code.
- **Payment status changes only through the signed webhook.** The return page only displays it.
- **Time:** store `timestamptz`, send ISO 8601 with `Z`, compute days and opening hours in the clinic's zone (`src/lib/time.ts`). Never use the server's or browser's zone.
- **Money** is integer cents.
- Migrations in `db/migrations` are append-only. Never edit one that has been released.
- Never log request bodies, cookies, passwords, emails or visit reasons.
- No secrets in Git. New settings go in `src/server/config.ts` and `.env.example`.

## Layout

- `src/lib/` pure functions, no I/O, safe to import anywhere
- `src/server/` database access and business rules
- `src/app/api/` thin routes: validate, call a service, return JSON
- `src/app/` pages; `src/components/` client components
- `scripts/` local stack, migrations, seed, backup, restore
- `fake-provider/` stand-in for a payment company, a separate process
- `phase1-todo/` separate exercise, no build step; do not mix with the app

Relative imports carry the `.ts`/`.tsx` extension so Node can run the scripts without a build.
