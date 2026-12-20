const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = fs.readFileSync('assets/js/teacher-ai-marking-review-ui.js', 'utf8');

const context = {
  window: {},
  data: { attempts: [] },
  state: { attemptDetail: { attempt: { aiMarkedAt: '2026-09-14T03:52:47Z', aiReport: {} } } },
  fmt: value => String(value || ''),
  getAssessment: () => null,
  getStudent: () => null,
  getSubject: () => null,
  console
};
context.window.window = context.window;
context.window.MAM_SUPABASE = null;
context.window.renderAssessments = () => '';
context.window.renderTeacherAttempt = () => '<main>attempt detail</main>';
context.window.h = value => String(value ?? '');
context.renderAssessments = context.window.renderAssessments;
context.renderTeacherAttempt = context.window.renderTeacherAttempt;
context.window.state = context.state;
context.window.data = context.data;
context.window.fmt = context.fmt;

vm.createContext(context);
vm.runInContext(source, context);

assert.equal(typeof context.window.renderTeacherAttempt, 'function', 'teacher attempt renderer should remain available');
assert.doesNotThrow(() => context.window.renderTeacherAttempt(), 'AI review detail must render without an undefined escape helper');
const html = context.window.renderTeacherAttempt();
assert.match(html, /AI marking quality review/);
assert.match(html, /attempt detail/);
assert.match(source, /const esc=.*window\.h/, 'escape helper should be defined in shared IIFE scope');

console.log('Teacher AI review detail contract passed.');
