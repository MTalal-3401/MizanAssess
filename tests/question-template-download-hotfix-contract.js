const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const hotfix = fs.readFileSync(path.join(root, 'assets', 'js', 'exceljs-template-hotfix.js'), 'utf8');

assert.ok(index.includes('assets/js/exceljs-template-hotfix.js'), 'Production must load the ExcelJS template hotfix.');
assert.ok(index.indexOf('assets/js/exceljs-template-hotfix.js') < index.indexOf('assets/js/llm-question-template-policy.js'), 'ExcelJS hotfix must load before the LLM template policy.');
assert.match(hotfix, /firstLooksLikeName/);
assert.match(hotfix, /secondLooksLikeAddress/);
assert.match(hotfix, /originalAdd\.call\(this, second, first\)/);

console.log('Question template download hotfix checks passed.');
