# Account recovery

This guide describes the earlier Resend flow retained under `AUTH_PROVIDER=legacy`. The default implementation now uses Firebase for email, username, and password; follow [Firebase authentication](firebase-authentication.md) for setup without a custom sending domain. Resend placeholders are not required for Firebase.

Sign-in continues to use a username and password. Recovery email is optional and must be explicitly verified. The application never treats an old `legacyEmail` value as a trusted recovery address.

## Local email setup

The Resend adapter is implemented, but a placeholder key cannot send mail. Put a real Resend API key only in the ignored local `.env`; do not paste it into chat, commit it, or expose it through a `NEXT_PUBLIC_` variable.

```dotenv
RESEND_API_KEY="re_replace_with_your_resend_api_key"
RESEND_FROM_EMAIL="Family Health Vault <onboarding@resend.dev>"
APP_URL="http://localhost:3000"
EMAIL_DAILY_LIMIT=90
EMAIL_PER_SECOND_LIMIT=2
```

Without a verified sending domain, use the test sender above and send only to the email address associated with your own Resend account. Resend rejects other recipients in this mode; see its [official error reference](https://resend.com/docs/api-reference/errors). The application does not know which address owns the Resend account, so a syntactically configured provider can still reject delivery.

`APP_URL` is the trusted application origin used in links. It must contain no path, credentials, query, or fragment. HTTP is accepted only for `localhost` or `127.0.0.1` outside production; production requires HTTPS. Links are never built from request-host headers.

After editing Docker environment values, recreate the app container so it receives them:

```bash
docker compose up -d --no-deps --force-recreate app
```

The mail budgets are shared across the application: at most 90 reserved delivery attempts in a 24-hour window and 2 in a one-second window by default. Failed attempts can consume these reservations. These controls complement per-account/request limits and do not establish production throughput or provider quota availability.

## Enroll and use a recovery address

1. Sign in with your username and open **Settings → Security**.
2. Enter your recovery email and current password. Request the verification email.
3. Open the email, check the username it identifies, and explicitly confirm verification. The link expires after 30 minutes and can be used once. Verification signs out existing sessions; sign in again.
4. If you later forget your password, choose **Forgot password** on the sign-in screen and enter your username. Only an account with a verified recovery address receives a reset email.
5. Open the reset email and set a new password within 15 minutes. A successful reset consumes the link, invalidates outstanding recovery tokens, and revokes existing sessions.

The public reset-request response does not reveal whether a username exists or has recovery configured. It does not confirm delivery. If a link expires or a newer request replaces it, request a new email. Removing recovery in Settings requires the current password and also revokes existing sessions and outstanding links.

Recovery links carry their secret in a `#token=` fragment, which is not included in the page's HTTP request. The page removes the fragment from the address bar after loading and keeps the token only for the active form. Reloading the page requires reopening the email link. Only token hashes are stored in the database; raw tokens, recipients, and provider error bodies are excluded from application logs. The email provider and recipient necessarily receive the link.

## Deployment and verification

Sending to actual users requires a verified Resend domain, a sender on that domain, a production HTTPS `APP_URL`, and the corresponding private Vercel environment variables. Apply the account-recovery migration before serving the new code. Configure provider quotas and operational alerts, then check verification and reset delivery using controlled accounts on the actual deployed origin.

No real email has been sent or delivery-tested during implementation; the local API key remains a placeholder. The adapter is covered by fake-fetch tests, including content, origin checks, idempotency, timeouts, and sanitized failures; database and HTTP tests cover recovery state, expiry, single use, and session revocation. These checks do not verify real credentials, sender permissions, inbox delivery, or email-link behavior through a live mail provider. The production build passes and all 21 migrations are applied locally; see [the security review](security-review.md) for the full evidence and remaining release checks.
