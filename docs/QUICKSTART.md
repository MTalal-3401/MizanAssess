# Local quickstart

MizanAssess is a development preview; use a fresh, disposable local Supabase stack and synthetic records only. No hosted backend or AI API is needed.

Follow the detailed, cross-platform [installation and administrator bootstrap instructions](../README.md#getting-started) in the main README. They cover prerequisites, migrations, public frontend configuration, first examiner, initial academic level and serving only the public application files.

Then follow the [teacher and student user guide](../README.md#using-mizanassess) to create an assessment, submit a synthetic attempt, review written answers manually and publish the result. MCQs use server-side deterministic scoring.

Run `npm test` for source checks and `bash scripts/checks/local-database.sh` only with the CLI, Docker and psql in an unlinked disposable checkout; that script resets the local database twice.

## Test-only legacy mock

The ordinary workflow has no AI provider. Keep `MIZAN_AI_MODE` unset and do not configure any model-provider key. The mock mode is test infrastructure only, not assessment functionality: it produces zero-confidence placeholders and no real marks. It must not be used for actual students or assessments.

The initial source and stubbed browser smoke jobs passed, while the database security/assessment suite failed at the active-concept fixture. See the [release status](../README.md#release-status-and-limitations) and [CI results](https://github.com/MTalal-3401/MizanAssess/actions) before relying on any setup.
