const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const policy = fs.readFileSync(path.resolve(__dirname, '..', 'assets', 'js', 'attempt-report-policy.js'), 'utf8');
const experience = fs.readFileSync(path.resolve(__dirname, '..', 'assets', 'js', 'student-experience-policy.js'), 'utf8');
const index = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
const numberingMigration = fs.readFileSync(path.resolve(__dirname, '..', 'supabase', 'migrations', '20260829083214_normalize_ai_attempt_question_numbers.sql'), 'utf8');

assert.match(index, /assets\/js\/attempt-report-policy\.js/, 'Attempt report policy must load in the browser.');
assert.match(index, /assets\/js\/student-experience-policy\.js/, 'Student experience cleanup must load after the attempt policies.');
assert.match(policy, /The submitted answers are locked in the database\.<\/p>/, 'Policy must explicitly remove the old database-lock sentence from the rendered report.');
assert.match(policy, /question\.text/, 'Attempt history must render the immutable question text.');
assert.match(policy, /question\.scenario/, 'Attempt history must render the saved scenario when present.');
assert.match(policy, /question\.requirements/, 'Attempt history must render saved question requirements.');
assert.match(policy, /normalizeQuestionReferences/, 'Historical AI reports must normalize leaked internal version IDs to public attempt question numbers.');
assert.match(numberingMigration, /displayQuestionNumber.*aq\.position/s, 'AI marking input must carry the assessment display position.');
assert.match(numberingMigration, /PUBLIC ASSESSMENT LABEL: Q%s/, 'The AI prompt data must explicitly identify the public assessment question label.');
assert.match(numberingMigration, /normalize_assessment_question_text/, 'AI report text must be normalized at the database boundary before display.');
assert.match(experience, /Print \/ Save PDF/, 'The cleanup policy must explicitly target the old print/PDF action.');
assert.match(experience, /markup = markup\.replace\([^\n]*printAttemptHistoryPdf/, 'The print/PDF action must be removed from the rendered student attempt report.');
assert.match(experience, /reassessment-footer/, 'Student reassessment must be rendered as a separate footer action.');
assert.match(experience, /Need a teacher to review the AI marking\?/, 'The reassessment action must be explained at the bottom of the report.');
assert.match(policy, /@page \{ size: A4;/, 'The dormant print renderer may remain internally reusable without exposing a student button.');
assert.doesNotMatch(policy, /question_version_solutions|from\(['"]question_solutions/, 'Report rendering must not bypass server-side solution release controls.');

console.log('Attempt report review checks passed.');
