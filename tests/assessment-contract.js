const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'assets', 'js', 'supabase-service.js'), 'utf8');
const seed = fs.readFileSync(path.join(root, 'assets', 'js', 'data.js'), 'utf8');
const migration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20260826162445_v5_live_assessment_engine.sql'),
  'utf8'
);
const markingMigrationName = fs.readdirSync(path.join(root, 'supabase', 'migrations'))
  .find((name) => name.endsWith('_v5_teacher_marking.sql'));
assert.ok(markingMigrationName, 'The teacher marking migration must be tracked.');
const markingMigration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', markingMigrationName),
  'utf8'
);

for (const rpc of [
  'save_assessment',
  'start_assessment_attempt',
  'save_attempt_answer',
  'submit_attempt',
  'get_assessment_attempt'
]) {
  assert.match(service, new RegExp(`rpc\\('${rpc}'`), `${rpc} must be called by the data service`);
  assert.match(migration, new RegExp(`function public\\.${rpc}\\b`), `${rpc} must exist in the migration`);
}

assert.match(migration, /create table public\.question_versions/);
assert.match(migration, /question_version_id bigint/);
assert.match(migration, /add column due_at timestamptz/);
assert.match(migration, /least\(v_now \+ make_interval/);
assert.match(migration, /question_version_solutions/);
assert.match(migration, /update public\.attempt_answers[\s\S]*locked_at = coalesce/);
assert.match(migration, /revoke insert, update, delete on table public\.attempts from authenticated/);
assert.match(migration, /revoke all on function public\.start_assessment_attempt\(uuid\)/);
assert.match(service, /rpc\('finalize_attempt_marking'/);
assert.match(markingMigration, /function public\.finalize_attempt_marking\b/);
assert.match(markingMigration, /attempts_pending_marking_idx/);
assert.match(markingMigration, /teacher_reviews_attempt_answer_key unique/);
assert.match(markingMigration, /revoke insert, update, delete on table public\.teacher_reviews from authenticated/);
assert.match(markingMigration, /status = 'marked'[\s\S]*final_mark_source = 'teacher'/);
assert.match(markingMigration, /when \(select private\.is_staff\(\)\) or at\.status = 'marked'[\s\S]*aa\.auto_awarded_marks/);
assert.match(markingMigration, /a\.solution_release_at <= now\(\)/);

assert.doesNotMatch(app, /saveAssessmentDemo/);
assert.doesNotMatch(app, /data\.attempts\.push/);
assert.match(app, /saveAssessmentLive/);
assert.match(app, /scheduleAnswerSave/);
assert.match(app, /submitSavedAttempt/);
assert.match(app, /finalizeTeacherMarking/);
assert.match(app, /Publish final result/);
assert.match(app, /Marking queue/);
assert.doesNotMatch(app, /q\.correct/);
assert.doesNotMatch(seed, /Fundamentals of Accounting|Data Foundations|Business Mathematics/);

console.log('Live assessment contract checks passed.');
