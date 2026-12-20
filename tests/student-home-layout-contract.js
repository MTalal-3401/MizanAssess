const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'assets', 'js', 'student-home-ui.js'), 'utf8');

const welcomeIndex = js.indexOf('<section class="student-min-welcome"');
const actionsIndex = js.indexOf('<section class="student-min-actions"');
const upcomingIndex = js.indexOf('<section class="student-min-upcoming"');

assert.ok(welcomeIndex >= 0, 'Student Home must have a welcome section.');
assert.ok(actionsIndex > welcomeIndex, 'Quick actions must follow the welcome section.');
assert.ok(upcomingIndex > actionsIndex, 'Upcoming assessments must appear below quick actions.');
assert.match(js, /nav\('subjects'\)/, 'Quick actions must provide subject navigation.');
assert.match(js, /nav\('attempts'\)/, 'Quick actions must provide attempt history navigation.');
assert.doesNotMatch(js, /AI performance summary/, 'Student Home must not show the retired overall AI summary.');

console.log('Student Home layout checks passed.');
