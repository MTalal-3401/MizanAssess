const fs = require('fs');
const assert = require('assert');

const index = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/student-assessment-experience-ui.js', 'utf8');
const css = fs.readFileSync('assets/css/student-assessment-experience-ui.css', 'utf8');

assert(index.includes('assets/css/student-assessment-experience-ui.css'), 'assessment experience stylesheet must be loaded');
assert(index.includes('assets/js/student-assessment-experience-ui.js'), 'assessment experience script must be loaded');
assert(js.includes("state.modal = 'assessment-start'"), 'starting an assessment should open instructions before creating the attempt');
assert(js.includes('beginAssessmentNow'), 'assessment instructions must preserve the existing startAssessment backend call');
assert(js.includes("state.modal === 'submit'"), 'final submission should have a review state');
assert(js.includes('confirmSubmit()'), 'existing final submission workflow must remain wired');
assert(js.includes('id="examTimer"'), 'existing countdown clock hook must remain present');
assert(js.includes('chooseOption(') && js.includes('updateTypedAnswer('), 'question inputs must remain wired to the existing autosave handlers');
assert(js.includes('renderAttemptResult'), 'result experience must remain available');
assert(css.includes('.assessment-question-nav'), 'question navigator styling must exist');
assert(css.includes('@media(max-width:640px)'), 'mobile assessment styling must exist');

console.log('Student assessment experience UI contract passed.');
