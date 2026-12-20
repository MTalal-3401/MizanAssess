const fs = require('node:fs');
const assert = require('node:assert/strict');

const loginPolicy = fs.readFileSync('assets/js/login-policy.js', 'utf8');
const loginCss = fs.readFileSync('assets/css/login-responsive-ui.css', 'utf8');
const createStudent = fs.readFileSync('supabase/functions/create-student-account/index.ts', 'utf8');

assert.match(loginPolicy, /password-visibility-toggle/, 'Login must provide a password visibility control.');
assert.match(loginPolicy, /input\.type = reveal \? 'text' : 'password'/, 'Password visibility control must toggle between masked and visible text.');
assert.match(loginPolicy, /Show password/, 'Password visibility control must have an accessible label.');
assert.match(loginCss, /password-visibility-toggle/, 'Password visibility control must be styled.');
assert.match(createStudent, /ABCDEFGHJKMNPQRSTUVWXYZ23456789/, 'Temporary password alphabet must avoid ambiguous characters.');
assert.match(createStudent, /Mam-\$\{code\.slice\(0, 4\)\}-\$\{code\.slice\(4\)\}/, 'Temporary passwords must use the human-readable Mam-XXXX-XXXX format.');
assert.match(createStudent, /must_change_password: true/, 'Temporary passwords must still require a first-login password change.');
assert.doesNotMatch(createStudent, /!@#\$%/, 'Temporary password generator should not use hard-to-communicate symbol sets.');

console.log('Password usability checks passed.');
