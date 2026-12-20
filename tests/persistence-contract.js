const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20260826112259_v5_enrolment_and_profile_persistence.sql'), 'utf8');
const service = fs.readFileSync(path.join(root, 'assets', 'js', 'supabase-service.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8');

for (const requiredSql of [
  'create table public.subject_enrolment_requests',
  'enable row level security',
  'request_subject_enrolment',
  'decide_subject_enrolment_request',
  'update_student_account',
  'update_my_profile',
  "'enrolment_requested'",
  "'enrolment_approved'",
  "'student_updated'"
]) {
  assert.ok(migration.includes(requiredSql), `Migration must include ${requiredSql}.`);
}

assert.match(migration, /on conflict \(student_id, subject_id\) where status = 'pending'/);
assert.match(migration, /grant select on table public\.subject_enrolment_requests to authenticated/);
assert.doesNotMatch(migration, /grant (?:insert|update|delete|all).*subject_enrolment_requests to authenticated/i);

for (const serviceMethod of [
  'listEnrolmentData',
  'requestSubjectEnrolment',
  'cancelSubjectEnrolmentRequest',
  'decideSubjectEnrolmentRequest',
  'updateStudentAccount'
]) {
  assert.match(service, new RegExp(`async function ${serviceMethod}\\b`));
  assert.match(service, new RegExp(`\\b${serviceMethod}\\b`));
}

assert.match(app, /await window\.MAM_SUPABASE\.updateStudentAccount\(/);
assert.match(app, /await window\.MAM_SUPABASE\.requestSubjectEnrolment\(/);
assert.match(app, /await window\.MAM_SUPABASE\.decideSubjectEnrolmentRequest\(/);
assert.match(app, /applyEnrolmentData\(enrolmentSnapshot\)/);

console.log('Persistence contract checks passed.');
