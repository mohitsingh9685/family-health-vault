# Staging

The Docker stack runs production builds of the family and admin apps against a separate PostgreSQL volume. The family app listens on localhost:3200 and the admin app listens on localhost:3201. The scheduler calls the family app's renewal endpoint once per minute.

1. Copy `.env.staging.example` to `.env.staging`. Set independent random hex values for the database password, Auth.js secret and scheduler secret. The scheduler secret needs at least 32 characters.
2. From the repo root run:

   ```sh
   docker compose --env-file .env.staging -f compose.staging.yaml up -d --build
   ```

3. Run the renewal smoke test:

   ```sh
   docker compose --env-file .env.staging -f compose.staging.yaml exec -T family node --import tsx scripts/verify-staging-renewal.ts
   docker compose --env-file .env.staging -f compose.staging.yaml logs --tail 10 renewals
   ```

The test inserts a synthetic paid family due in two seconds, waits for the scheduler and checks that the family receives a new month and one successful automatic payment record. It removes the fixture afterward. It also checks that the admin sign-in page responds and that the job rejects requests without valid authorization.

## Hosted staging

Deploy the two commands in `compose.staging.yaml` behind separate HTTPS origins. Set `AUTH_URL` and `APP_URL` to the family origin and `ADMIN_ORIGIN` to the admin origin. Supply credentials from a dedicated Firebase project with Email/Password sign-in and add the test admin's Firebase UID to `ADMIN_FIREBASE_UIDS`. Local HTTP is sufficient for the automated check. Admin sign-in uses an HTTPS origin.

Use a dedicated database named `fhv_staging` and apply the checked-in Prisma migrations. Configure separate storage and email credentials if testing those features. The simulator requires both `FHV_ENVIRONMENT=staging` and `BILLING_MODE=simulated` on both apps. On a different host, configure a scheduler to make an authenticated GET to the family app at `/api/cron/billing-renewals` with `Authorization: Bearer <BILLING_CRON_SECRET>`. Use a single scheduler per environment and monitor non-200 responses. Simulated renewal writes an invoice record and moves the next billing date forward in the same transaction. Duplicate scheduler calls recheck the due date before writing.
