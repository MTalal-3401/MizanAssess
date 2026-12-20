const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const js = fs.readFileSync(path.join(root, 'assets/js/student-attempts-ui.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets/css/student-attempts-ui.css'), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(index.includes('assets/css/student-attempts-ui.css'), 'student attempts stylesheet must be loaded');
assert(index.includes('assets/js/student-attempts-ui.js'), 'student attempts script must be loaded');
assert(js.includes('window.renderStudentAttempts = function renderStudentAttemptsRedesign'), 'student attempts renderer must override the base page');
assert(js.includes('All Attempts') && js.includes('student-attempts-score-ring') && js.includes('student-attempts-ai-grid'), 'attempt history and performance overview must be present');
assert(js.includes('studentAttemptsSubject') && js.includes('studentAttemptsStatus') && js.includes('studentAttemptsSearch'), 'attempt filters/search must be present');
assert(js.includes("openResult('") && js.includes("startAssessment('"), 'existing view/resume actions must remain wired');
assert(js.includes('ai-insight-summary') && js.includes('data-mam-insight-refresh'), 'AI performance summary refresh hook must remain compatible');
assert(css.includes('.student-attempts-layout') && css.includes('@media(max-width:720px)'), 'responsive attempts layout styles must be present');

console.log('Student Attempts UI contract passed.');
