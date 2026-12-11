# Security and correctness review

This review covers the existing application before OCR and AI work. It records concrete repairs and verification; it is not a guarantee that all possible vulnerabilities have been eliminated. The current cloud deployment contains dummy data.

## Repairs

| Area | Result |
| --- | --- |
| Account identity | New accounts require a verified Firebase email, unique normalized username, and password. Sign-in accepts username or email; both aliases share an account attempt budget. Existing accounts connect only after current-password confirmation and email verification. Database uniqueness and a single-password-authority constraint protect identity mapping. Legacy email values never auto-link accounts. |
| Sessions and passwords | Firebase-connected users have no local password hash. Provider sessions are checked with revocation detection on every app session read. Password reset/change, provider disablement, account connection, and deletion invalidate prior sessions. Existing local accounts retain their current hashes until explicit connection. Password input limits prevent bcrypt truncation for legacy accounts. |
| Recovery email | Firebase sends verification/reset emails using its default sender and hosted action pages. Public reset-request responses are generic, and email attempts are rate-limited. The older Resend implementation remains under explicit legacy compatibility: current-password enrollment, 30-minute verification/15-minute reset tokens stored as hashes, and bounded delivery requests. Firebase identities are deleted through a durable queue; UID-only tombstones prevent stale requests from reattaching retired identities. |
| Family isolation | Membership checks are included in protected data queries. Database relations revoke shares when the owner leaves a family. Ownership transfers serialize and preserve one owner. Old invitations are invalidated on transfer; acceptance rechecks the issuer's current authority. |
| Appointments | Only a current family member who is the creator or patient can change an appointment. Patient departure removes the family appointment. Creator departure or account deletion preserves appointments for patients who remain. |
| Upload and deletion | Upload signatures bind file type, exact length, and create-only writes. Per-account hourly, record-count, and byte limits include pending reservations and survive concurrent requests. Completion validates stored metadata and file signatures. Deletion jobs survive account cascades and retry storage failures. Stale uploads are cleaned up without deleting legacy metadata-only records. Download responses disable caching. |
| Request validation | JSON bodies are bounded. Invalid dates, measurements, units, and unsafe password lengths are rejected. Responses and server logs avoid exposing database errors, medical values, or signed URLs. |
| Health displays | Latest values are selected independently for each measurement type. Charts preserve elapsed-time spacing, convert supported units, and distinguish a single observation from a continuous trend. |
| Navigation and organization | Shared profile form, authenticated onboarding, clearer feature folders, removed unused components, visible sign-in links, mobile navigation, family context preservation, and compatibility redirects for renamed pages. |
| Dependencies | Patched framework/tooling dependencies and scoped overrides; the package lock is verified with a clean Linux Docker installation as well as local checks. |

## Verification

Verified on 25 September 2026:

| Check | Result |
| --- | --- |
| Unit tests | 25 passed, including identity normalization, production/emulator isolation, password limits, storage, measurements, transaction retry behavior, and the legacy email adapter. |
| Integration tests | 25 existing regression tests plus 8 Firebase emulator tests passed. Firebase coverage includes verification before vault creation, duplicate races, reset/session revocation, account-preserving connection, cross-account linking rejection, password changes, provider disablement, durable deletion, retired identities, and shared alias throttling. |
| Database migrations | All 22 migrations passed on disposable databases and are applied to the existing local Docker database. A fresh backup preceded the Firebase migration; original account IDs/password fingerprints and core data counts were unchanged. No account was automatically enrolled in Firebase. |
| Production compilation | `npm run build -- --webpack` and the post-build TypeScript check passed after a clean install with the repaired cross-platform lockfile. |
| Static checks | TypeScript, ESLint, Prisma schema validation, and whitespace checks passed. |
| Dependency installation | Clean `npm ci` passed on macOS and Node 22/Linux Docker. Missing optional platform entries were repaired; the compatible UUID 11 override also avoids an older Gaxios dependency. |
| Dependency audit | Zero known vulnerabilities reported for both clean installs. |
| Running local app | Signup, sign-in, and forgot-password return `200`; the private email settings endpoint returns `401` without authentication. Browser checks confirmed the three signup fields, username-or-email sign-in, and updated recovery form. Earlier browser checks also covered the retained legacy token pages. Live Firebase settings are placeholders, so new email signup/delivery is not active locally yet. |

Automated checks use disposable local databases, dummy storage credentials, a mocked Resend transport, and the official local Firebase Auth emulator. They cover migration collisions and account preservation; simultaneous duplicate registration; session revocation; cross-family access; invitation and ownership races; appointment permissions and lifetime; sharing revocation; upload policy; storage cleanup; measurement correctness; protected page rendering; and verified recovery/reset behavior. No real email has been sent or delivery-tested.

The test runner never takes the application's `DATABASE_URL` as a test target. Before migrating the existing local Docker database, a fresh private PostgreSQL archive was created and its archive structure was checked. A before/after comparison verified the same account IDs and password hashes, plus unchanged family, record, measurement, and appointment counts. No legacy email was automatically enrolled for recovery. The local app container was recreated with the generated client, patched packages, and updated environment.

No Vercel deployment, Neon migration, real Firebase identity creation, or AWS configuration change was performed. Real S3 operations and inbox delivery are not part of these tests. Firebase integration is implemented; project setup, credentials, email templates, quotas, and delivery need live verification. No custom email domain is needed with Firebase's default sender; see [Firebase setup](firebase-authentication.md). Automatic content classification is still planned: the upload form requests written reports, but file-type/signature validation alone cannot distinguish a photograph of a report from a diagnostic scan image.

## Release work still required

- Rehearse migration on a disposable Neon branch, verify backups can be restored, and define rollback and retention policies.
- Test actual S3 private access, CORS, IAM permissions, upload completion, object-version deletion, and retry behavior using dummy files. File-signature checks do not replace malware scanning.
- Set production cleanup capacity, monitoring, and alerts; the daily 25-job schedule is a demo baseline.
- Configure trusted ingress and hosting-layer abuse protection; tune request and storage budgets for legitimate traffic.
- Configure Firebase Email/Password authentication, server credentials, authorized domains, and default email templates; verify live enrollment/reset delivery and quotas. Measure provider revocation-check latency under load. Complete remaining sensitive-action reauthentication, audit history, and agreed data-handling policies before real health-data use.
- Complete pagination and remaining record-management UI controls; load-test realistic histories and concurrent traffic. The current checks do not establish capacity for thousands of simultaneous users.
- Separate the patient from the uploader before extracting reports or answering questions. OCR, document classification, embeddings, and RAG are still future phases.

Previously issued download links can remain valid until their five-minute expiry after revocation. Files already downloaded cannot be remotely revoked. These limits must be reflected in the production sharing policy.
