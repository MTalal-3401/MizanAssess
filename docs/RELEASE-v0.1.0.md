# MizanAssess v0.1.0

First public evaluation release of the independent, AGPL-3.0 educational assessment platform.

## Highlights
- Scheduled assessments, subject enrolment, immutable question versions, MCQ scoring and examiner-led written marking.
- Removal of all AI/OCR provider and mock-review routes; no AI API or subscription required.
- Private grade publication through the assessment RPC, role/ownership checks and private answer-page storage.
- A clearer score presentation module and updated PDF library.
- Reproducible source checks, clean local database migration replays, synthetic actor and audit assertions, offline browser smoke, real browser dependency checks, and authenticated examiner and candidate browser integration.

## Scope
This is an evaluation release, not a production readiness certification. It has no hosted database, deployment, bundled student records, exam content, or AI credentials. Use a fresh disposable local environment and synthetic data; the historical preview schema was refined as a fresh-install baseline. Full UI acceptance, operational and transitive dependency/SRI review, accessibility and institution-specific retention/backup policies remain to be completed before real-world use. See the README and dependency review for setup and limitations.

MizanAssess is distinct from the original private MAM-LMS; this release does not modify or deploy that system.
