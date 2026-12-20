const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.resolve(__dirname, '..');
const overview = fs.readFileSync(path.join(root, 'assets', 'js', 'teacher-overview-ui.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'assets', 'js', 'app.js'), 'utf8');

assert.match(app, /function openStudentForm\b/, 'The established student creation workflow must exist.');
assert.match(overview, /Create Student ID/);
assert.match(overview, /openStudentForm\(\)/, 'Overview Create Student ID actions must use the established student form workflow.');
assert.doesNotMatch(overview, /openCreateStudentModal\(\)/, 'Overview must not call a non-existent student modal helper.');

console.log('Teacher overview student creation wiring checks passed.');
