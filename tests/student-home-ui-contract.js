const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets', 'js', 'student-home-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets', 'css', 'student-home-ui.css'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(index.includes('assets/css/student-home-ui.css'), 'Student Home CSS must be loaded.');
assert.ok(index.includes('assets/js/student-home-ui.js'), 'Student Home JS must be loaded.');
assert.ok(index.indexOf('assets/js/student-home-ui.js') > index.indexOf('assets/js/student-experience-policy.js'), 'Student Home override must load after student experience policy.');
assert.match(js, /student-min-home/, 'Student Home must render the minimalist home layout.');
assert.match(js, /Good to see you/, 'Student Home must greet the student.');
assert.match(js, /View Subjects/, 'Student Home must link to subjects.');
assert.match(js, /My Attempts/, 'Student Home must link to attempts.');
assert.match(js, /Upcoming Assessments/, 'Student Home must show upcoming assessments.');
assert.match(js, /nav\('subjects'\)/, 'Subjects quick action must navigate to subjects.');
assert.match(js, /nav\('attempts'\)/, 'Attempts quick action must navigate to attempts.');
assert.doesNotMatch(js, /AI performance summary/, 'Student Home must not include a misleading overall AI summary.');
assert.match(css, /student-min-home/, 'Minimal home layout must be styled.');
assert.match(css, /student-min-actions/, 'Student Home quick actions must be styled.');
assert.match(css, /student-min-upcoming/, 'Upcoming assessments must be styled.');
assert.match(css, /@media\(max-width:760px\)/, 'Student Home must remain responsive.');

console.log('Student Home UI checks passed.');
