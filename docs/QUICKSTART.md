# Local quickstart

MizanAssess is a development preview; use a fresh, disposable local Supabase stack and synthetic records only. No hosted backend or AI API is needed.

Follow the detailed, cross-platform [installation and administrator bootstrap instructions](../README.md#getting-started) in the main README. They cover prerequisites, migrations, public frontend configuration, first examiner, initial academic level and serving only the public application files.

Then follow the [teacher and student user guide](../README.md#using-mizanassess) to create an assessment, submit a synthetic attempt, review written answers manually and publish the result. MCQs use server-side deterministic scoring.

Run `npm test` for source checks and `bash scripts/checks/local-database.sh` only with the CLI, Docker and psql in an unlinked disposable checkout; that script resets the local database twice.

## Provider-free operation

No AI credentials or mock mode are needed or supported. Review current CI results before using the evaluation release.
