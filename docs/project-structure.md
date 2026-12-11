# Project structure

Application code lives in `src`. Folders describe a feature or responsibility; component filenames use lowercase words separated by hyphens. Next.js requires names such as `page.tsx`, `layout.tsx`, and `route.ts`, so those filenames stay unchanged.

## Folder map

| Location | Responsibility |
| --- | --- |
| [`src/app`](../src/app) | Page routes, server-side page data, shared layouts, and HTTP endpoints under `api`. |
| [`src/components`](../src/components) | UI components grouped by feature: authentication/recovery, appointments, dashboard, family, health records, health trends, profile, and settings. |
| [`src/components/layout`](../src/components/layout) | Shared application navigation and the public site header. |
| [`src/components/ui`](../src/components/ui) | Small reusable presentation elements, such as the loading indicator. |
| [`src/lib`](../src/lib) | Database access, transactions, storage, measurement formatting, chart calculations, and HTTP helpers. |
| [`src/lib/auth`](../src/lib/auth) | Family authorization, Firebase identity/session integration, legacy recovery, and request throttling. |
| [`src/lib/email.ts`](../src/lib/email.ts) | Resend delivery retained for the legacy recovery flow. |
| [`src/lib/dashboard`](../src/lib/dashboard) | Queries for family summaries, latest measurements, and health trends. |
| [`src/lib/validation`](../src/lib/validation) | Shared schemas for usernames, passwords, profiles, families, records, and measurements. |
| [`src/auth.ts`](../src/auth.ts) | Auth.js credentials, sessions, and session revocation. |
| [`src/types`](../src/types) | Application type extensions, including the authenticated session shape. |
| [`prisma`](../prisma) | Database schema and versioned SQL migrations. |
| [`tests`](../tests) | Unit tests and database/HTTP integration tests in `integration`. |
| [`scripts`](../scripts) | The isolated integration-test runner and storage cleanup command. |
| [`docs`](.) | Product requirements, delivery roadmap, and engineering guides. |
| [`public`](../public) | Static assets served directly by Next.js. |
| [`.github/workflows`](../.github/workflows) | Automated validation in CI. |

Root configuration files belong at the repository root: `package.json`, `next.config.ts`, `tsconfig.json`, `prisma.config.ts`, `compose.yaml`, and `vercel.json`. Local environment values belong in the ignored `.env`; `.env.example` documents the required configuration.

## Pages and components

| URL | Main implementation |
| --- | --- |
| `/home` | [`home/page.tsx`](../src/app/home/page.tsx) loads data for [`health-dashboard.tsx`](../src/components/dashboard/health-dashboard.tsx). |
| `/health-records` | [`health-records/page.tsx`](../src/app/health-records/page.tsx) and [`health-records-workspace.tsx`](../src/components/health-records/health-records-workspace.tsx) combine medical documents and measurement entry. |
| `/family` | Family selection; `/family/[familyId]` manages members and family settings. |
| `/family/member/[memberId]` | A membership-specific view of authorized health data. `memberId` identifies a family membership, not a user account. |
| `/appointments` | Family appointments and their creation/actions. |
| `/health-trends` | Measurement history and charts. |
| `/settings` | Profile, security, privacy, and account sections. |
| `/onboarding` | Authenticated profile and family setup, including creating or joining another family. |
| `/forgot-password` | Request a reset using username or email; Firebase uses its default hosted email-action pages. |
| `/verify-recovery-email` and `/reset-password` | Legacy Resend confirmation forms consuming emailed fragment tokens. |

`/health-records` is the canonical records page. [`/medical-record`](../src/app/medical-record/page.tsx) remains a small compatibility redirect and preserves a single `familyId` query value. Internal navigation uses `/health-records`.

API names describe stored resources: `/api/medical-records` handles document records and files; `/api/health-measurements` handles numerical readings. These API routes remain separate from the combined UI route.

[`app-navigation.tsx`](../src/components/layout/app-navigation.tsx) supplies shared desktop and mobile navigation. Family controls live in [`components/family`](../src/components/family), rather than among route files.

## Profile and account identity

`User.username` is a unique sign-in alias. `firebaseUid` connects a verified Firebase identity to the existing database account, and `accountEmail` is its email alias. Connected accounts have no local `passwordHash`; a SQL constraint enforces this distinction. Username rules live in [`validation/username.ts`](../src/lib/validation/username.ts); availability checks provide feedback, while the database enforces uniqueness. `Profile.name` is the person's display name and does not need to be unique. Relationships and authorization use stable database account IDs.

`User.legacyEmail` retains the old database value for existing-account migration. It is not collected for new accounts, displayed in the app, used for sign-in, or trusted for recovery. Optional `recoveryEmail` and `recoveryEmailVerifiedAt` fields represent the explicitly verified recovery address; `AccountRecoveryToken` stores expiring token hashes and their purpose.

[`auth/firebase.ts`](../src/lib/auth/firebase.ts) implements server-only provider calls and revoked-session verification. [`auth/firebase-accounts.ts`](../src/lib/auth/firebase-accounts.ts) handles registration, explicit existing-account connection, reset requests, and durable identity deletion. [`email-signin-settings.tsx`](../src/components/settings/email-signin-settings.tsx) appears in Settings → Security. [Firebase setup](firebase-authentication.md) explains behavior and emulator tests. [`auth/account-recovery.ts`](../src/lib/auth/account-recovery.ts) and the older recovery settings remain for legacy accounts.

[`profile-form.tsx`](../src/components/profile/profile-form.tsx) contains the shared fields, validation, and save behavior for onboarding and settings. The settings wrapper adds the section heading; the onboarding server page loads existing values. [`/profile`](../src/app/profile/page.tsx) redirects to the profile section of `/settings`, preserving a single `familyId` query value.

## Generated files and migrations

Do not manually edit `node_modules`, `.next`, `src/generated/prisma`, `next-env.d.ts`, or `*.tsbuildinfo`. Package installation, Next.js, Prisma generation, and TypeScript recreate them. Edit [`prisma/schema.prisma`](../prisma/schema.prisma) and run `npm run db:generate` to update the generated database client. Local tool metadata such as `.kiro` and `.vercel` is not application source.

Migration directories use `YYYYMMDDHHMMSS_short_description/migration.sql`, for example [`20260925130000_username_identity`](../prisma/migrations/20260925130000_username_identity/migration.sql). Add a new migration for a database change; keep previously applied names and SQL unchanged. Preserve SQL-only constraints, indexes, and triggers when making later schema changes.

See the [README](../README.md) for setup, verification commands, and deployment prerequisites. The integration runner uses a disposable local database; `storage:cleanup` is a maintenance operation that can delete queued files and is not a read-only check.
