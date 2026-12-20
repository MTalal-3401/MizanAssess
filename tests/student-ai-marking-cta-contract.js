const fs = require('fs');
const assert = require('assert');

const index = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/student-ai-marking-cta-hotfix.js', 'utf8');
const css = fs.readFileSync('assets/css/student-ai-marking-cta-hotfix.css', 'utf8');

assert(index.includes('assets/js/student-ai-marking-cta-hotfix.js'), 'AI marking CTA hotfix script must be loaded');
assert(index.includes('assets/css/student-ai-marking-cta-hotfix.css'), 'AI marking CTA stylesheet must be loaded');
assert(js.includes("status === 'submitted'"), 'AI marking CTA must be available on submitted attempts');
assert(js.includes('some(isWrittenQuestion)'), 'AI marking CTA must require at least one written question');
assert(js.includes('runAiAttemptMarking()'), 'AI marking CTA must call the existing AI marking backend workflow');
assert(js.includes('!alreadyMarkedByAi'), 'AI marking CTA must not offer a duplicate marking request after AI marking exists');
assert(js.includes('not dependent on the result announcement date'), 'CTA must explain that result release timing is separate from AI marking');
assert(css.includes('.student-ai-marking-cta'), 'AI marking CTA must have dedicated styling');

console.log('Student AI marking CTA contract passed.');
