# MizanAssess
**Assess intelligently. Mark transparently.**

MizanAssess is an open-source educational assessment platform for building question banks, delivering timed tests, deterministic MCQ scoring, examiner review of written and uploaded responses, and evidence-based assessment feedback.

## Development preview — not ready for production
This is the initial independent source preview of MizanAssess. HTML, CSS and JavaScript form the frontend; Supabase supplies Auth, PostgreSQL and private file storage. The default configuration has no backend credentials. Paid AI is deliberately disabled. An explicitly enabled mock review mode creates zero-confidence workflow placeholders, not academic grades; an examiner must enter every final written mark.

Standalone reading, practice and external exam history have been removed from the assessment schema. The assessment taxonomy and existing internal compatibility identifiers remain. Use synthetic records only until integration and security checks pass. Never connect this preview to an existing institutional database.

## Getting started
See [local setup](docs/QUICKSTART.md), [security](SECURITY.md), and the [roadmap](docs/ROADMAP.md). Run `npm test` for source and mocked workflow checks. The GitHub CI includes a separate disposable Supabase database replay and security workflow; consult its actual result before use. No live hosted backend, paid model or production release is provided.

Licensed under AGPL-3.0-only; see [LICENSE](LICENSE).
