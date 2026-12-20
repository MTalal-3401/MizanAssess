const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const helper = fs.readFileSync(path.join(root, 'assets', 'js', 'student-solution-release-ui.js'), 'utf8');
const attempts = fs.readFileSync(path.join(root, 'assets', 'js', 'student-attempts-ui.js'), 'utf8');
const subject = fs.readFileSync(path.join(root, 'assets', 'js', 'student-subject-ui.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(helper, /solutionReleaseAt/, 'Solution visibility must use the configured solution release time.');
assert.match(helper, /releaseAt\s*<=\s*Date\.now\(\)/, 'The local button must not appear before the release time.');
assert.match(helper, /getAssessmentAttempt\(attemptId\)/, 'Opening a solution must fetch a fresh server-authorized attempt payload.');
assert.match(helper, /some\(question\s*=>\s*question\.solution\)/, 'The client must confirm the server actually released solution content.');
assert.match(helper, /state\.showPublishedAnswers\s*=\s*true/, 'Opening a released solution must reveal published answers in the result view.');
assert.match(attempts, /View solution/, 'Attempt history must show a View solution action after release.');
assert.match(attempts, /openPublishedSolution/, 'Attempt history must use the secure solution opener.');
assert.match(subject, /View solution/, 'Subject assessment/history views must show a View solution action after release.');
assert.match(subject, /openPublishedSolution/, 'Subject views must use the secure solution opener.');
assert.match(app, /payload\.questions\.some\(question=>question\.solution\)/, 'The result page must remain driven by server-authorized solution payloads.');
assert.match(index, /student-solution-release-ui\.js/, 'The solution release controls must be loaded in production.');

console.log('Student solution release contract checks passed.');
