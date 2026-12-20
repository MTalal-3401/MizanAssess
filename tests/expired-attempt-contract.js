const fs = require('fs');
const path = require('path');
const assert = require('assert');

const migrations = path.resolve(__dirname, '..', 'supabase', 'migrations');
const expiry = fs.readFileSync(path.join(migrations, '20260830083328_auto_submit_expired_attempts.sql'), 'utf8');
const orderingFix = fs.readFileSync(path.join(migrations, '20260830083542_fix_expired_attempt_mcq_marking.sql'), 'utf8');

assert.match(expiry, /add column submission_reason text/i, 'Attempts must record how they were submitted.');
assert.match(expiry, /'time_expired'/, 'Timed-out submissions must have an explicit reason.');
assert.match(expiry, /create or replace function private\.sweep_expired_attempts/i, 'A server-side expiry sweep is required.');
assert.match(expiry, /status = 'in_progress'[\s\S]*due_at <= now\(\)/i, 'The sweep must target only overdue in-progress attempts.');
assert.match(expiry, /for update skip locked/i, 'Concurrent expiry sweeps must not process the same attempt twice.');
assert.match(expiry, /submitted_at = v_attempt\.due_at/i, 'Timeout submissions must preserve the authoritative due time.');
assert.match(expiry, /attempt_auto_submitted/i, 'Timeout submission must be auditable.');
assert.match(expiry, /cron\.schedule\([\s\S]*mizanassess-expire-attempts[\s\S]*\* \* \* \* \*/i, 'The expiry sweep must run every minute.');
assert.match(expiry, /revoke all on function private\.sweep_expired_attempts\(integer\) from public, anon, authenticated/i, 'The expiry worker must remain service/internal only.');

assert.match(orderingFix, /insert into public\.attempt_answers \(\s*attempt_id, question_id, question_version_id\s*\)/i, 'Missing answer rows must be created before locking.');
assert.doesNotMatch(orderingFix, /insert into public\.attempt_answers \(\s*attempt_id, question_id, question_version_id, locked_at\s*\)/i, 'The corrected sweep must not create rows pre-locked.');
assert.match(orderingFix, /auto_awarded_marks = case[\s\S]*locked_at = coalesce/i, 'MCQ marks and locking must be applied in the same protected update.');
assert.match(orderingFix, /qv\.question_type = 'mcq'/i, 'Only MCQs receive automatic marks.');
assert.match(orderingFix, /at\.submission_reason = 'time_expired'[\s\S]*aa\.auto_awarded_marks is null/i, 'The repair must be narrowly limited to missing MCQ marks on timeout submissions.');

console.log('Timed-attempt expiry checks passed.');
