const fs = require('fs');

const html = fs.readFileSync('index.html', 'utf8');
const js = fs.readFileSync('assets/js/student-profile-ui.js', 'utf8');
const css = fs.readFileSync('assets/css/student-profile-ui.css', 'utf8');

const assert = (condition, message) => { if (!condition) throw new Error(message); };

assert(html.includes('assets/css/student-profile-ui.css'), 'Student Profile stylesheet is not loaded.');
assert(html.includes('assets/js/student-profile-ui.js'), 'Student Profile script is not loaded.');
assert(html.indexOf('student-profile-ui.js') > html.indexOf('student-experience-policy.js'), 'Student Profile override must load after student-experience-policy.js.');
assert(js.includes('window.renderStudentProfile = function'), 'Student Profile renderer override is missing.');
assert(js.includes('saveStudentProfile(event)'), 'Existing student profile save action must be preserved.');
assert(js.includes('changeStudentPassword(event)'), 'Existing student password action must be preserved.');
assert(js.includes("nav('attempts')"), 'Attempt history navigation is missing.');
assert(js.includes("nav('enrolment')"), 'Enrolment navigation is missing.');
assert(js.includes('Learning overview'), 'Learning overview section is missing.');
assert(js.includes('Personal information'), 'Personal information section is missing.');
assert(js.includes('Password & account security'), 'Security section is missing.');
assert(css.includes('.student-profile-summary-grid'), 'Student Profile responsive layout styles are missing.');

console.log('Student Profile UI contract passed.');
