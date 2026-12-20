const fs = require('fs');
const assert = require('assert');

const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/teacher-overview-ui.js', 'utf8');
const css = fs.readFileSync('assets/css/teacher-overview-ui.css', 'utf8');

assert.ok(html.includes('assets/css/teacher-overview-ui.css'), 'Teacher overview stylesheet must be loaded.');
assert.ok(html.includes('assets/js/teacher-overview-ui.js'), 'Teacher overview policy must be loaded.');
assert.ok(js.includes('Welcome back'), 'Overview must include the redesigned welcome hero.');
assert.ok(js.includes('Quick Actions'), 'Overview must include Quick Actions.');
assert.ok(js.includes('Assessment Overview'), 'Overview must include Assessment Overview.');
assert.ok(js.includes('Recent Activity'), 'Overview must include Recent Activity.');
assert.ok(js.includes('Create Student ID'), 'Overview must include Create Student ID action.');
assert.ok(js.includes('Upload Questions'), 'Overview must include Upload Questions action.');
assert.ok(js.includes('Manage Subjects'), 'Overview must include Manage Subjects action.');
assert.ok(!js.includes('Contact Support'), 'Contact Support must not be included.');
assert.ok(!js.includes('User Guide'), 'User Guide must not be included.');
assert.ok(css.includes('.teacher-home-metrics'), 'Overview metric grid styling must exist.');
assert.ok(css.includes('.teacher-home-actions-grid'), 'Quick action grid styling must exist.');

console.log('Teacher overview UI contract checks passed.');
