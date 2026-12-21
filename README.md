# Family Health Vault

A Next.js application for private health records, measurements, family sharing, and appointments. The demo uses Vercel, Neon PostgreSQL, and private Cloudflare R2 storage. AI report ingestion and RAG are planned; they are not implemented yet.

See [the five-part roadmap](docs/project-roadmap.md), [agreed product requirements](docs/product-requirements.md), and [project structure](docs/project-structure.md).

## Admin site

The separate [admin app](docs/admin.md) runs at [localhost:3001](http://localhost:3001). Use `npm run dev:admin` with approved Firebase UIDs, or `npm run dev:admin:demo` for a temporary local emulator login. Both options use the configured database for the dashboard, family directory and user access controls. Confirmed changes in demo mode affect local records. The family site stays on port 3000.

## Accounts and usernames

New accounts use a verified email, a unique username, and a password. Firebase Authentication sends verification/reset emails from its default domain and manages passwords. Sign in with either username or email. Usernames contain 3–30 letters, digits, periods, or underscores; they start and end with a letter or digit and cannot contain consecutive periods. Case and surrounding spaces are normalized, so `Mohit` and `mohit` identify the same account. Profile names remain separate and need not be unique.

The sign-up form checks availability as the user types. The database also enforces normalized uniqueness, including concurrent registrations. A duplicate registration returns `409` with `Username already taken`; availability feedback alone never reserves a username.

Existing accounts receive usernames derived from their old email prefixes, with deterministic numbered suffixes for collisions. Account IDs, profiles, memberships, and password hashes are preserved. The old email column is retained as `legacyEmail` for migration continuity; new accounts do not collect it and authentication does not use or expose it. Existing sessions must sign in again after this migration.

Existing username-only accounts keep working. Connect a verified email in **Settings → Security** using the current password to migrate the same account to Firebase. After connection, Firebase is the sole password authority and the old local hash is removed. `legacyEmail` is never automatically trusted or linked. [Firebase setup](docs/firebase-authentication.md) covers project configuration, migration, email quotas, and testing. Firebase needs no custom sending domain. No real email has been sent or delivery-tested during implementation. The previous Resend enrollment UI is available in `AUTH_PROVIDER=legacy` mode. In Firebase mode, an unlinked account with a verified legacy address can still request a reset by username while Resend remains configured. See the [legacy recovery guide](docs/account-recovery.md).

Public sign-up, availability, and sign-in endpoints have database-backed request budgets. Per-username sign-in attempts are limited separately. Set `TRUSTED_CLIENT_IP_HEADER` only when the hosting ingress overwrites that header; otherwise arbitrary clients could forge the address. Without that setting, the global and per-username limits still apply. Review these budgets and add hosting-layer abuse protection against the intended production traffic.

## Local setup

Use Node.js 22 or newer. Copy `.env.example` to `.env` and configure PostgreSQL, Auth.js, and private storage. Keep credentials out of version control.

Email signup/recovery requires the Firebase project ID, Web API key, and private Admin SDK service-account settings in `.env`; follow [Firebase setup](docs/firebase-authentication.md). The checked-in example contains placeholders. Existing local accounts remain usable while Firebase is being configured, but new email signup is unavailable until configuration is complete. For local username/password development without Firebase, set `AUTH_PROVIDER=legacy` in the ignored local `.env`. Docker environment edits require `docker compose up -d --no-deps --force-recreate app`; restarting alone does not replace the container environment.

With Docker:

```bash
docker compose up -d --build
```

Open [http://localhost:3000](http://localhost:3000). The development container generates the Prisma client and applies migrations on startup. After a change to `package-lock.json`, refresh the app’s named dependency volume before restarting:

```bash
docker compose stop app
docker compose run --rm --no-deps app npm ci
docker compose up -d --no-deps app
```

Without the app container, start local PostgreSQL and set `DATABASE_URL` to that local database, then run:

```bash
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run dev
```

`Dockerfile.dev` is for development. On a conventional production server use `npm run build` and `npm run start`. Builds bundle Geist fonts from the installed package. `npm run build -- --webpack` is the supported alternate builder when Turbopack cannot run in the local environment.

## Verification

```bash
npm run db:validate
npm test
npm run lint
npm run test:integration
npm run build
npm run typecheck
npm audit --audit-level=high
```

Integration tests require local PostgreSQL on `127.0.0.1:5432`, credentials in `POSTGRES_USER` / `POSTGRES_PASSWORD` in `.env` (or environment variables in CI), and port 3101 available. They create a unique `fhv_test_*` database, apply every migration, start a separate app server, test actual HTTP sessions and database behavior, and remove the test database afterward. They never use the application's `DATABASE_URL` as the test target. Test R2 credentials are placeholders; no real medical files are accessed.

The Firebase suite runs separately with the official local Auth emulator; see [the test command](docs/firebase-authentication.md#verification-and-limits). The GitHub Actions workflow runs both integration suites with a disposable PostgreSQL service. Dependency overrides address Prisma tooling advisories and Gaxios's older UUID dependency; revisit them when compatible upstream releases include the fixes.

## Applying Part 1 to a deployment

These are release steps, not actions performed by the local test suite:

1. Back up the target database and rehearse the migration on a disposable Neon branch. Use Neon's pooled endpoint for application traffic. Apply the checked-in migrations with `npm run db:migrate:deploy` through a deployment process before serving the new code.
2. The migrations add session versioning, normalized usernames, membership-bound sharing and appointments, a single-owner index, storage cleanup, legacy recovery tokens, optional Firebase identities, and durable identity cleanup. The database enforces a single password authority per user. No existing account is automatically migrated to Firebase. Stale grants and appointments for patients who already left a family are removed. Deleting a creator's account preserves another member's appointments. If a family already has multiple owners, the migration fails for manual reconciliation rather than silently changing ownership. Preserve the SQL-only constraints, partial index, and deletion trigger in future migrations.
3. Existing sessions must sign in again. Password changes, successful recovery-email verification/removal, and password reset invalidate sessions on all devices. Passwords are limited to 72 UTF-8 bytes because bcrypt otherwise truncates them. Existing oversized-password accounts need a separately verified recovery path before real-user migration; old email values are not automatically enrolled.
4. Configure the R2 permissions and CORS below, set a strong `CRON_SECRET` in Vercel, and verify the authenticated cleanup route. Configure Firebase Email/Password authentication, server credentials, authorized domains, and default email templates as described in [Firebase setup](docs/firebase-authentication.md). Deploy the application only after those prerequisites are ready.
5. Test uploads, completion retries, shared reads, revocation, account deletion, cleanup, recovery verification, and password reset using controlled accounts and dummy files against the actual deployment. Confirm that object versions are removed and inspect pending cleanup jobs. Local mocks do not establish that live IAM/CORS or email delivery is correct.

Local verification and cloud release are separate. Vercel, Neon, and R2 configuration are not updated by the local Docker rollout. See [the security review](docs/security-review.md) for verified results and remaining release checks.

## Cloudflare R2 for new records

1. Activate [R2](https://developers.cloudflare.com/r2/get-started/). Create a private Standard bucket per environment. Use the default jurisdiction and leave public access disabled.
2. In the bucket settings, add a CORS policy. For local development use the JSON below. Replace localhost with the exact family app origin for each deployment. The admin app does not need bucket access.

```json
[{"AllowedOrigins":["http://localhost:3000"],"AllowedMethods":["PUT","GET","HEAD"],"AllowedHeaders":["content-type","content-length","if-none-match"],"MaxAgeSeconds":300}]
```

3. In R2 Overview under Account Details, manage API tokens. Create an Object Read & Write token scoped to that bucket. Set R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY in the family server environment. Use the generated access key pair, never the API token value. Configure cleanup workers with the same settings. Never expose these credentials to the browser.
4. Restart locally with `docker compose up -d --force-recreate app`. Run `npm run test:r2` for localhost or `npm run test:r2 -- https://your-family-host.example` with the matching environment. It writes a disposable PNG, tests overwrite protection and download, then deletes the test object.
5. R2 keys use `medical/{family}/{owner}/r2/{id}`. Migrate and verify any legacy records and resolve pending cleanup jobs before deployment. The app refuses legacy keys and does not transfer old files automatically.

## Private file requirements

Uploads use a five-minute presigned PUT bound to the approved content type, exact byte length, and `If-None-Match: *`. The browser supplies that conditional header and automatically supplies the file length. Reusing a URL to overwrite an object is rejected. Completion validates stored size, MIME type, and signature; this is not a malware scanner.

Each file is limited to 10 MiB. By default each account can prepare 20 uploads per hour and reserve up to 1,000 records. Storage is pooled by family plan. An explicit UPLOAD_STORAGE_LIMIT_MB adds an account-wide cap. Pending uploads count toward capacity; deleting a reservation does not reset its hourly attempt count. A serializable transaction checks capacity and creates the reservation together, preventing concurrent requests from exceeding it. Configure positive whole-number `UPLOADS_PER_HOUR`, `UPLOAD_STORAGE_LIMIT_MB` (MiB), and `UPLOAD_RECORD_LIMIT` values for the product's storage policy. These are application limits, not a replacement for provider billing alerts or hosting-layer abuse protection.

Download responses instruct clients not to cache health files. Links expire after five minutes. A link already issued may remain usable until expiry even after a share is revoked; subsequent app requests recheck permissions. This cannot erase a file that someone has already downloaded.

## File deletion and maintenance

Deleting a record or account removes database access and creates a cleanup job in the same transaction. The independent queue survives account cascades. Recent uploads wait until at least one hour after preparation to let outstanding upload URLs expire. Workers delete the R2 object, retry failures with backoff, and retain unfinished jobs after interruption. Uploads abandoned for 24 hours are removed and queued too.

`vercel.json` includes a daily authenticated cleanup schedule. The worker processes at most 25 ready jobs per invocation; delete endpoints also attempt cleanup after sending their response. This is a demo baseline. Before admitting thousands of users, configure sufficient worker frequency/capacity, a deletion-time objective, and alerts for oldest pending jobs and retry failures. Missing IAM permission or object-retention locks keep the job pending instead of falsely reporting storage deletion.

For an intentional local maintenance run against the database configured in `.env`:

```bash
npm run storage:cleanup
```

This command **deletes queued files and abandoned uploads**. It is not a read-only health check. Files orphaned before this migration need a separately reviewed R2 inventory reconciliation; the new queue cannot reconstruct their deleted metadata. Backup retention and deletion are separate production policies.

## Production work remaining

Part 1 improves the existing foundation. It does not establish readiness for real medical data or a thousand-user workload. Parts 2–5 cover patient attribution, complete record controls, pagination, OCR and background processing, grounded AI answers, load testing, monitoring, backup restoration, abuse controls, and the production release.
