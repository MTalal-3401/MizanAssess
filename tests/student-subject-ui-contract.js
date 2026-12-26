const fs = require('fs');

const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/student-subject-ui.js', 'utf8');
const css = fs.readFileSync('assets/css/student-subject-ui.css', 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(html.includes('assets/css/student-subject-ui.css'), 'student subject CSS must be loaded');
assert(html.includes('assets/js/student-subject-ui.js'), 'student subject JS must be loaded');
assert(js.includes('window.renderSubject=function'), 'student subject renderer override missing');
assert(js.includes('Subject results'), 'subject-level assessment summary must remain available');
assert(!js.includes('Study Text'), 'standalone Study Text area must be removed from assessment-only edition');
assert(js.includes('<h2>Assessments</h2>'), 'subject assessments must remain available');
assert(js.includes("openResult('"), 'existing result action must remain wired');
assert(js.includes("startAssessment('"), 'existing assessment start action must remain wired');
assert(css.includes('.ss-assessment-table'), 'subject assessment table styling missing');
assert(css.includes('@media(max-width:760px)'), 'mobile subject styling missing');

console.log('Student Subject UI contract checks passed.');
