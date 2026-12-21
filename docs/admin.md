# Family Health Vault admin site

The admin site is a separate Next.js app in `admin/`. It shares the root npm installation, Firebase utilities, and Prisma client with the family app. Run all commands at the repository root. The dashboard and directories query the configured PostgreSQL database on the server. No sample directory data is added.

## Managing the vault

- **Overview** shows users, families, unexpired and unclaimed invitations, and suspended accounts. Account growth groups existing accounts and families by creation month in India time. It includes the current month to date and excludes deleted accounts. The sign-in breakdown counts linked Firebase identities and username-only accounts. Use the refresh button to reload the database totals.
- **Families** supports search by family name or owner, membership filters and an open invitation filter. Opening a family shows its owner, members, and pending invites. Rename the family, revoke an invite, or transfer ownership to an active member. A transfer keeps the old owner as a member and revokes unused invitations.
- **Users** supports search by profile name, username or linked account email. Open an account to inspect memberships, sign it out on all devices, suspend access, or reactivate it. Each change increments the vault session version. Suspension blocks both legacy and Firebase sign-in to the family app. It leaves Firebase itself, existing shares and memberships intact. Admin access is managed separately.
- **History** lists the five latest admin changes per user or family. Confirmed changes and their audit entries commit together. Each entry stores the administrator UID, action, timestamp and relevant IDs. Directory access excludes recovery addresses, passwords, birth dates, phone numbers, medical records and files.
- Real payments are outside this release.

## Local setup

Use Node.js 22 or newer, the root [local configuration](../README.md#local-setup), and running local PostgreSQL. Verify that `DATABASE_URL` points to your local database before migrating.

```sh
npm ci
npm run db:generate
npm run db:migrate:deploy
```

The existing family app can keep running on port 3000. Start the admin app on port 3001 using **one** of the following options.

### Try a test account

With the Firebase CLI installed and port 9099 free, run `npm run dev:admin:demo`. Open [localhost:3001](http://localhost:3001) and use the temporary email and password printed in the terminal. **The login is temporary. The directory and all confirmed edits use your actual local PostgreSQL database.** Use the demo only on a trusted development machine. The Auth emulator is restricted to loopback and a demo project. Each restart generates a new password. Stop the demo with Ctrl+C before running the integration suite or the regular admin app.

### Approve a real administrator

1. Choose a verified Email/Password account in the configured [Firebase project](firebase-authentication.md). In Firebase Console, open Authentication → Users and copy the account's **User UID**.
2. Copy `admin/.env.example` to `admin/.env.local`. Set `ADMIN_FIREBASE_UIDS` to the exact UID, or a comma-separated list of UIDs. The local dev server reads the database URL and four Firebase settings from the root `.env` if they are absent in the admin environment.
3. Run `npm run dev:admin` and open [localhost:3001](http://localhost:3001). Sign in with the approved account's email and password.

An empty UID list blocks sign-in. There is no public admin registration, username fallback, or automatic access for family owners. To remove access, remove the UID and restart or redeploy the admin site. For immediate provider-wide revocation, disable the account in Firebase or revoke its refresh tokens.

## Vercel deployment

1. Keep the existing family project rooted at the repository root. Create a second Vercel project from the same repository for the admin site. Use the same production branch (`main`) for both. Keep production secrets out of previews.
2. Back up the production Neon branch. Review pending migrations before applying them. This release adds sessions, management, plans, billing and staff. Existing families start on Free with three seats and 500 MiB. Over-limit families retain existing data but may be unable to add members or files. The family setting `UPLOAD_STORAGE_LIMIT_MB=1024` retains a separate 1 GiB account cap.
3. From the updated repository root with dependencies installed, use the Neon **direct** migration URL with a migration role. In macOS zsh, paste it at the hidden prompt. The subshell keeps the value out of shell history and leaves local settings untouched. Check the printed database and pending migrations before entering yes.

```zsh
(
  read -rs 'DATABASE_URL?Neon direct URL: '
  echo
  [[ "$DATABASE_URL" == postgres*://* ]] || exit 1
  export DATABASE_URL
  ./node_modules/.bin/prisma migrate status
  read -r 'answer?Apply pending migrations to this database? Type yes: '
  [[ "$answer" == yes ]] && npm run db:migrate:deploy
)
```

If status reports a failed or divergent history, stop and reconcile it before deploying. Never run a database reset. Vercel production builds perform a read-only schema check. If the automatic family build failed before migration, redeploy the latest main commit after migration. Confirm family sign-in works before granting admin access.
4. In the new project select Next.js, Node 24 and Root Directory **admin**. Enable **Include files outside the root directory in the Build Step** for the shared dependencies, Prisma schema and source. Leave build and output overrides off. The admin vercel.json installs with `cd .. && npm ci` and runs the admin build. The family cleanup cron stays with the root project.
5. Add the production variables below. Use a pooled URL to the same database for runtime. Set ADMIN_ORIGIN to the assigned production hostname including https:// and no trailing slash. If Vercel assigns another domain, update the value and redeploy. For a super admin, copy the verified Email/Password user's UID from Firebase Authentication → Users. Do not use a project ID, email or emulator account.
6. Open / in a private window. Expect /signin. Verify the approved UID can open the dashboard, a regular account is denied, and signing out blocks direct access to /users. Test on the configured production domain.

## Security and deployment

- Sign-in and sign-out check the full request origin. A database-backed rate limit protects password attempts. Each one-hour session uses a separate HttpOnly, SameSite=Strict cookie. Only a token digest is stored in PostgreSQL. Sign-out deletes the session. The family site's cookies are independent. Browsers share cookies across ports on the same hostname, so use a separate HTTPS hostname for the deployed admin site.
- Each protected page calls `requireAdmin()`. Any new admin API or mutation must call `currentAdmin()` and reject a missing identity **before** reading or changing data. Both helpers check expiry, the Firebase project, approved UID, verified email, provider status, and [Firebase revocation time](https://firebase.google.com/docs/auth/admin/manage-sessions).
- Apply all five December 20 migrations once to the target database before starting the new app. Build with `npm run build:admin`. Start using `npm run start:admin` behind HTTPS. Set `ADMIN_ORIGIN` to the exact HTTPS origin without a trailing slash, and set `ADMIN_FIREBASE_UIDS`, `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` in the admin runtime. Optionally set `APP_URL` to the family app URL for the return link. Keep all settings server-only. Never set `FIREBASE_AUTH_EMULATOR_HOST` on a deployment.
- Use a restricted runtime database role and separate migration credentials. Alongside sessions and rate limits, allow reading directory fields on User, Profile, Family, FamilyMember and FamilyInvitation. Limit changes to user session version and suspension, family name, update timestamps, member roles, invitation revocation, and reading and inserting AdminEvent rows. The admin app uses aggregate storage metadata as described below and needs no R2 credentials.
- Deploy the family application with the same Prisma schema and updated sign-in checks before enabling user management. Regenerate the client in a running development container with `docker compose exec app npm run db:generate`.
- Run `npm run typecheck:admin` and the [Firebase integration suite](firebase-authentication.md#verification-and-limits). Tests run the admin site on port 3102 against the Auth emulator and a disposable database.

## Plans

Use Plans to create, edit or hide offers. Hidden plans keep existing families enrolled. Free is the default for every family and must stay active at ₹0. Editing a plan updates all enrolled families immediately. Lowering limits preserves existing members and uploads but blocks further additions above either limit. Use Families → select a family → Change plan to assign another available tier. The admin database role also needs access to Plan and family plan fields, plus aggregate storage usage through the storage key and file size columns.

The owner counts toward the member cap. Pending invitations reserve no seats. Each file counts once against its original family using the medical storage prefix, including pending reservations until cleanup or deletion. Sharing or leaving a family does not move the charge. Insights and CSV exports show only the signed-in member’s own uploads under that family. Storage units use 1,048,576 bytes per MB. An explicitly configured UPLOAD_STORAGE_LIMIT_MB remains an additional account-wide ceiling.

## Local billing

Run the migrations and regenerate Prisma for both servers after updating. Family owners can open Billing directly or from Family plan. Admins can see the next five scheduled renewals or expirations and all transactions under Billing. Use Families → select a family → Billing and renewals for any family, including one without payment history.

- The local Razorpay simulator records successful and failed attempts. No checkout credentials, payment details or provider requests are used. Production disables simulation and scheduled billing. The admin database role needs read access to Payment and the family billing fields.
- Success creates a printable demo invoice with the original family name, plan, INR amount and service dates. Use Print / Save PDF. Failed attempts leave access unchanged. Deleting a family also deletes its simulated history.
- Owner checkout replaces the previous term immediately. Existing assignments and complimentary admin changes have no expiry until a paid period starts. Renewing early adds one calendar month from the current end, using the original day in IST where possible.
- Auto-renewal starts off. The local family development server checks up to 100 due families on startup and every minute. While stopped, due changes wait until restart. An opted-in family receives one new month at the current price, with no back charges. Otherwise it moves to Free and keeps existing members and records. Hidden offers still renew for enrolled families.

## Staff administrators

The verified Firebase UIDs in `ADMIN_FIREBASE_UIDS` have super-admin access. Use **Admins** to create or disable staff, assign section permissions, and set new staff passwords. A staff email must be available in Firebase. Staff use their assigned password without email verification, and the super admin handles staff password changes. The sign-in page sends self-service reset links only to super admin accounts. Staff permissions are checked on every request. Apply the staff migration and give the admin database role access to `StaffAdmin`. The family app also reads this table to keep staff credentials out of family enrollment and recovery.
