# Local setup (development, not yet verified end-to-end)

1. Install Node.js 22+, an up-to-date Supabase CLI and Docker. Use a disposable local environment, never an existing institutional project.
2. From the repository root, run `supabase start` then `supabase db reset --local`. Do not run `db push` against a linked project.
3. Use the local public anon/publishable key shown by `supabase status`. Export `MIZAN_SUPABASE_URL=http://127.0.0.1:54321` and `MIZAN_SUPABASE_PUBLISHABLE_KEY`, then run `node scripts/setup/configure.mjs`. The generated configuration and CSP are local changes; do not commit configured files.
4. Use the local Auth admin interface to provision an initial examiner, setting the trusted `app_metadata.role` to `admin` before creating the user. Do not grant staff roles through a browser or user-editable metadata. The bootstrap procedure and role tests remain to be verified.
5. Serve the frontend using `python -m http.server 8080 --bind 127.0.0.1`; open the loopback URL in a browser. No real personal data, paid AI or public hosting until release checks pass.
6. Run `npm test` for local source checks.

Standalone reading, practice and external-exam history have been removed from the assessment schema. This preview is not yet a verified clean-install distribution. No sample user passwords are included.

## Test-only mock review
By default all paid AI routes reject requests. For synthetic local workflow testing only, set `MIZAN_AI_MODE=mock` in the Edge Function environment and use the same variable when generating the loopback frontend config. This is test infrastructure, not AI grading. It does not read uploaded files, contact a provider, consume tokens or assign a real mark; the examiner must enter marks manually. Never enable mock mode for real candidate records. The frontend flag does not authorize the server.

Run `bash scripts/checks/local-database.sh` only from an unlinked disposable checkout to start the local stack, replay twice, and exercise synthetic access and submission/review checks. Requires the Supabase CLI, Docker and psql. No hosted project is accessed.
