const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const policy = fs.readFileSync(path.join(root, 'assets', 'js', 'llm-question-template-policy.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.ok(index.includes('assets/js/llm-question-template-policy.js'), 'Production must load the LLM template policy.');
assert.ok(index.indexOf('assets/js/llm-question-template-policy.js') > index.indexOf('assets/js/subject-modules-policy.js'), 'LLM template policy must load after academic hierarchy policy.');
assert.match(policy, /One row in QUESTIONS represents one complete question/);
assert.match(policy, /Subject → Module → Unit → Concept/);
assert.match(policy, /Set Active = TRUE for every generated question/);
assert.match(policy, /const headers = \[[\s\S]*'External Question ID'[\s\S]*'Module Code'[\s\S]*'Unit Code'[\s\S]*'Concept'[\s\S]*'Model Answer'[\s\S]*'Marking Scheme'/);
assert.match(policy, /workbook\.addWorksheet\('CATALOG'/);
assert.match(policy, /workbook\.addWorksheet\('FIELD GUIDE'/);
assert.match(policy, /legacyWorkbookFromFlat/);
assert.match(policy, /if \(!source\.Sheets\.QUESTIONS\) return previousParse\(file, catalog\)/);
assert.match(policy, /link\.download = 'MizanAssess-Question-Bank-LLM-Template\.xlsx'/);

console.log('LLM-friendly Question Bank template checks passed.');
