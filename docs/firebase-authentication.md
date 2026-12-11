# Firebase email, username, and password

Firebase Authentication manages passwords and sends verification/reset emails from its default domain. The app stays on Vercel; health data, usernames, and family permissions stay in PostgreSQL/Neon. No custom sending domain or Resend key is needed for this flow.

## Configure a Firebase project

1. Open [Firebase Console](https://console.firebase.google.com/) and create or select a project.
2. Open **Authentication → Get started → Sign-in method**, enable **Email/Password**, and save. Email-link/passwordless sign-in is not used.
3. In **Project settings → General**, register a Web app if none exists. Copy the project ID and Web API key from its configuration.
4. Open **Project settings → Service accounts → Firebase Admin SDK → Generate new private key**. Save the downloaded JSON privately. Use its `client_email` and `private_key` values below. Never commit the JSON or paste the private key into chat.
5. Under **Authentication → Settings → Authorized domains**, add `family-health-vault-bice.vercel.app` and `localhost` for development. New Firebase projects may not include localhost by default.
6. Under **Authentication → Templates**, keep Firebase's default email action handler and sender. Set the app's display name and review the templates. Do not point Firebase's action URL at the old Resend `/reset-password` or `/verify-recovery-email` pages; those accept a different token format.

Replace the placeholders in the ignored local `.env`:

```dotenv
AUTH_PROVIDER="firebase"
FIREBASE_PROJECT_ID="your-project-id"
FIREBASE_WEB_API_KEY="your-web-api-key"
FIREBASE_CLIENT_EMAIL="firebase-adminsdk-example@your-project-id.iam.gserviceaccount.com"
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE_KEY_CONTENT\n-----END PRIVATE KEY-----\n"
APP_URL="http://localhost:3000"
```

These values are read only by the server; none require a `NEXT_PUBLIC_` prefix. Keep the private key's newlines, either as `\n` sequences or a quoted multiline value. `AUTH_SECRET` and the existing database/storage settings are still required. The server checks credentials against Firebase and uses the Admin SDK to verify identities and revoked sessions.

After changing Docker environment values, reload the app container:

```bash
docker compose up -d --no-deps --force-recreate app
```

For Vercel, set the same private Firebase variables in the correct deployment environment, set `APP_URL=https://family-health-vault-bice.vercel.app`, apply the checked-in database migrations before serving the new code, and redeploy. Never set `FIREBASE_AUTH_EMULATOR_HOST` on Vercel or another real deployment. Local placeholders do not activate Firebase or change the existing cloud deployment.

## User flows

- **New account:** enter a unique username, email, and password. Firebase sends a verification email. Keep the signup tab open while you verify the link. The app checks for verification and opens profile setup automatically. The vault account is created only after verification. If you close or reload the tab, submit the same signup details to resume. A username is assigned when registration finishes, so another user can take it while email verification is pending.
- **Sign in:** use username or email plus password. Firebase is the only password authority for a connected account; no old local password hash remains usable.
- **Forgot password:** enter username or email. Firebase sends a reset link and displays its own reset form. Return to the app and sign in after resetting. The response does not reveal whether the account exists or confirm delivery. Email entry also supports recovery of an unfinished Firebase registration.
- **Existing local account:** sign in with the current username/password, then open **Settings → Security → Email and password recovery**. Enter an email and the current password. Verify the email, return, and select **Connect email** again with the current password. The same password becomes the Firebase password; the account ID, username, profile, memberships, and health data are preserved. Current sessions are signed out. Existing unverified/legacy email values are never automatically linked.
- **Password change:** the Settings password form reauthenticates with Firebase and revokes previous sessions. Password resets through Firebase also revoke app sessions: each session check verifies the provider session with revocation checking enabled. This requires Firebase availability and adds a provider lookup to authenticated requests; performance at production concurrency remains to be measured.
- **Account deletion:** the database records a durable Firebase identity-deletion job before deleting the vault. Cleanup runs after the response and retries through the existing cleanup cron if the provider is unavailable. A UID-only tombstone remains after cleanup so a stale request can never attach that retired identity to a new vault. A later registration receives a new Firebase identity.

An email already connected to a different vault cannot be attached to an existing account. Email matching alone never merges accounts. Connected emails are displayed in Security settings; an in-app email-change flow is not part of this update.

## Verification and limits

Use Node.js 22 or later. Local integration tests keep the previous username/Resend flow under the explicit `AUTH_PROVIDER=legacy` compatibility setting. The default/new signup flow is Firebase. Both kinds of existing accounts can sign in; changing this environment setting never re-enables a local password for a Firebase account.

Run the Firebase suite against the official Auth emulator and a fresh, automatically removed PostgreSQL database:

```bash
npx --yes firebase-tools@15.31.0 emulators:exec --project demo-family-health-vault --config firebase.test.json --only auth "npm run test:firebase"
```

The emulator uses only `127.0.0.1` and a `demo-` project. The app rejects emulator configuration in production, on Vercel, or with a real project ID. Test verification/reset links stay inside the emulator; no real emails are sent. The existing suite runs with `npm run test:integration`; unit checks run with `npm test`.

[Firebase's published limits](https://firebase.google.com/docs/auth/limits), checked on 25 September 2026, list 150 password-reset emails/day and 1,000 verification emails/day on Spark. The app additionally limits email requests per address and reserves at most 90 Firebase email attempts per 24-hour window across verification and reset requests. Review quotas and abuse protection before opening registration to real users. Test success does not establish inbox delivery or capacity for thousands of simultaneous users.

References: [Admin setup](https://firebase.google.com/docs/admin/setup), [Authentication REST API](https://firebase.google.com/docs/reference/rest/auth), and [session revocation](https://firebase.google.com/docs/auth/admin/manage-sessions).
