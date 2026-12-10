# Family Health Vault — Product Requirements

## Agreed product direction

- Build a production product intended for thousands of real users.
- Fast initial rendering, responsive interactions, and reliable operation under load are core requirements.
- The current deployment is a demo using dummy data. Production use with real health data is the intended future state, not the current readiness claim.
- The user has authorized Part 1: fix existing vulnerabilities and bugs locally. AI implementation and production deployment remain later phases.
- New accounts use a unique username, verified email, and password. Firebase Authentication handles passwords and email recovery using its default sending domain. Users can sign in with username or email; the database enforces username and linked-identity uniqueness.
- Existing accounts connect Firebase only after confirming the current password and verifying email. Account IDs, profiles, memberships, and health data survive the transition; old email values never auto-link accounts. Password changes and resets revoke previous sessions. Live Firebase project setup and email delivery verification remain release prerequisites.
- Consolidate duplicate screens and forms, use descriptive feature folders and filenames, and preserve working links when routes are renamed.

## Existing platform

- Next.js application hosted on Vercel.
- Neon PostgreSQL, accessed through Prisma.
- Private AWS S3 storage for original medical documents.
- Authentication, family membership and sharing, medical records, health measurements, and appointments already exist.

## Agreed AI scope

Users should be able to ask questions about their own authorized health records and measurements, with source references and clear handling of missing evidence.

Allowed source material:

- Digital blood reports and discharge summaries.
- Photographs or scans of written medical reports.
- Written X-ray, MRI, and CT reports authored by radiologists.

Raw diagnostic X-ray, MRI, and CT images are excluded from AI interpretation. File extension alone does not distinguish a report photograph from a diagnostic image. Mixed or uncertain documents need appropriate classification or review; the assistant must not invent findings from scan images.

Use document retrieval for written evidence and structured database queries with deterministic calculations for measurement statistics. Preserve patient identity, original values, units, reference ranges, report dates, and source locations. Distinguish the uploader from the patient and extracted observations from confirmed measurements.

No custom model training is required for the initial architecture. AI provider, exact models, OCR service, and background-job provider have not yet been selected. OpenAI was discussed as an option, not selected by the user.

## Production engineering requirements

- Keep document extraction, OCR, and indexing in durable background jobs with progress, retries, bounded concurrency, and duplicate-processing protection.
- Keep core navigation and record access usable when AI processing is slow or unavailable. Stream AI answers where appropriate and expose meaningful progress and error states.
- Use appropriate database indexes, bounded queries, pagination, and serverless-compatible connection pooling. Measure query plans and connection use with representative data.
- Place application execution, database, and storage regions deliberately for the intended users; do not assume that default regions meet latency requirements.
- Cache only with explicit user and patient boundaries. Recheck current authorization before retrieving evidence, generating answers, or displaying protected sources.
- Apply sharing revocation and deletion to derived text, embeddings, and other retained copies as well as original records. Define conversation retention and source-access behavior.
- Validate numerical extraction, units, dates, patient attribution, and answer citations. Unsupported conclusions must not be presented as established medical facts.
- Add rate limits, request and upload limits, AI usage budgets, timeouts, and graceful recovery from provider failures.
- Establish automated tests, retrieval and answer evaluations, load tests, monitoring, error reporting, backup/restore verification, and deployment rollback procedures before a public production launch.
- Resolve the correctness, access, storage cleanup, and verification gaps identified in the initial project review before treating the application as production-ready.

## Performance planning

Performance must be demonstrated against an agreed workload, not described as guaranteed zero latency.

Proposed starting targets, subject to agreement and measurement:

- At the 75th percentile on representative devices and networks: largest contentful paint at or below 2.5 seconds, interaction to next paint at or below 200 milliseconds, and cumulative layout shift at or below 0.1.
- Define and measure 95th-percentile latency budgets separately for core APIs, retrieval, time to first useful AI output, and complete AI answers.
- Test realistic record histories, document sizes, simultaneous users, upload bursts, and AI-provider limits. Keep document-processing throughput separate from interactive request latency.

Thousands of registered users does not establish the number of simultaneous active users. Peak concurrency, user geography, expected document volume, AI query rate, operating budget, availability target, and recovery objectives remain to be specified.
