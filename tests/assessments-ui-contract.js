const fs=require('fs');
const js=fs.readFileSync('assets/js/assessments-ui.js','utf8');
const css=fs.readFileSync('assets/css/assessments-ui.css','utf8');
const html=fs.readFileSync('index.html','utf8');
function assert(ok,msg){if(!ok){console.error(msg);process.exit(1)}}
assert(html.includes('assets/css/assessments-ui.css'),'Assessments stylesheet is not loaded.');
assert(html.includes('assets/js/assessments-ui.js'),'Assessments script is not loaded.');
assert(js.includes("state[stateKey]=state[stateKey]||{tab:'live'"),'Assessment UI state missing.');
assert(js.includes("tabButton('live','Live'"),'Live tab missing.');
assert(js.includes("tabButton('drafts','Drafts'"),'Drafts tab missing.');
assert(js.includes("tabButton('completed','Completed'"),'Completed tab missing.');
assert(js.includes("tabButton('archived','Archived'"),'Archived tab missing.');
assert(js.includes('Marking queue'),'Marking queue missing.');
assert(!js.includes('All Student Attempts'), 'Redundant All Student Attempts panel must be removed.');
assert(!js.includes('renderAttemptHistoryPanel'), 'Removed panel must no longer be rendered.');
assert(js.includes("editAssessment('${a.id}')"),'Assessment edit action missing.');
assert(js.includes("openTeacherAttempt('${attempt.id}')"),'Marking review action missing.');
assert(css.includes('.assessment-metrics'),'Assessment KPI styling missing.');
console.log('Assessments UI contract passed.');
