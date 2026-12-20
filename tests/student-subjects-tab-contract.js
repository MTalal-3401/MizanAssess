const fs = require('fs');
const assert = require('assert');

const index = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/student-subjects-ui.js', 'utf8');
const css = fs.readFileSync('assets/css/student-subjects-ui.css', 'utf8');

assert(index.includes('assets/js/student-subjects-ui.js'), 'student Subjects tab script must be loaded');
assert(index.includes('assets/css/student-subjects-ui.css'), 'student Subjects tab stylesheet must be loaded');
assert(js.includes("['subjects','Subjects']"), 'student navigation must contain Subjects');
assert(js.includes("state.route==='subjects'"), 'Subjects route must render a dedicated page');
assert(js.includes('enrolledSubjectIds'), 'Subjects page must derive subjects from approved enrolments');
assert(js.includes("onclick=\"openSubject('"), 'subject cards must open the existing subject detail flow');
assert(js.includes("requestEnrolment('"), 'Subjects page must allow enrolment requests directly');
assert(css.includes('.student-subjects-grid'), 'Subjects page card grid styling must exist');
assert(css.includes('@media(max-width:640px)'), 'Subjects page must include mobile styling');

console.log('Student Subjects tab contract passed.');
