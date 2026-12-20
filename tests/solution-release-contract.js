const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase', 'migrations', '20260829163237_release_solutions_after_submission.sql'),
  'utf8'
);
const app = fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8');
const helper = fs.readFileSync(path.join(root, 'assets', 'js', 'student-solution-release-ui.js'), 'utf8');
const attempts = fs.readFileSync(path.join(root, 'assets', 'js', 'student-attempts-ui.js'), 'utf8');
const subject = fs.readFileSync(path.join(root, 'assets', 'js', 'student-subject-ui.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.doesNotThrow(() => new Function(helper), 'The student solution release helper must be valid JavaScript.');
assert.match(migration, /at\.submitted_at is not null/, 'Solutions must require a submitted attempt.');
assert.match(migration, /at\.status in \(''submitted'', ''marking'', ''review'', ''marked''\)/, 'Submitted and review states must not block scheduled solutions.');
assert.match(migration, /a\.solution_release_at is not null/, 'A solution release time must still be configured.');
assert.match(migration, /replace\(v_definition, v_old, v_new\)/, 'The migration must replace the previous marked-only solution gate.');
assert.match(app, /payload\.questions\.some\(question=>question\.solution\)/, 'The student result view must still be driven by server-authorized solution payloads.');
assert.match(helper, /solutionReleaseAt/, 'Solution visibility must use the configured solution release time.');
assert.match(helper, /releaseAt\s*<=\s*Date\.now\(\)/, 'The View solution button must not appear before the release time.');
assert.match(helper, /getAssessmentAttempt\(attemptId\)/, 'Opening a solution must fetch a fresh server-authorized attempt payload.');
assert.match(helper, /some\(question\s*=>\s*question\.solution\)/, 'The client must verify that the server actually released solution content.');
assert.match(helper, /state\.showPublishedAnswers\s*=\s*true/, 'Opening a solution must reveal the released answers in the result view.');
assert.match(attempts, /openResult\(/, 'Attempt history must open the authorized assessment result.');
assert.match(subject, /openResult\(/, 'Subject assessments must open the authorized assessment result.');
assert.match(app, /state\.showPublishedAnswers\?'Hide Solutions':'View Solutions'/, 'The result view must reveal solutions only when included in the authorized payload.');
assert.match(index, /student-solution-release-ui\.js/, 'The student solution release controls must be loaded in production.');

console.log('Scheduled solution release contract checks passed.');
