const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sandbox = { console, window: {} };
sandbox.window.window = sandbox.window;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'js', 'question-bank-import.js'), 'utf8'), sandbox, { filename: 'question-bank-import.js' });

const rows = sandbox.window.MAM_IMPORT.catalogReferenceRows({
  levels: [
    { id: '1', code: 'CAF', name: 'Certificate', active: true },
    { id: '2', code: 'OLD', name: 'Archived', active: false }
  ],
  subjects: [
    { id: '6', levelId: '1', code: 'CAF 3', name: 'Digital Literacy', active: true },
    { id: '7', levelId: '2', code: 'OLD 1', name: 'Old subject', active: true },
    { id: '8', levelId: '1', code: 'CAF 8', name: 'Archived subject', active: false }
  ],
  chapters: [
    { id: '15', subjectId: '6', code: 'CAF3-02', name: 'Updated chapter name', position: 2, active: true },
    { id: '14', subjectId: '6', code: 'CAF3-01', name: 'First chapter', position: 1, active: true },
    { id: '16', subjectId: '6', code: 'CAF3-03', name: 'Archived chapter', position: 3, active: false },
    { id: '17', subjectId: '7', code: 'OLD1-01', name: 'Inactive level chapter', position: 1, active: true },
    { id: '18', subjectId: '8', code: 'CAF8-01', name: 'Inactive subject chapter', position: 1, active: true }
  ]
});

assert.deepEqual(JSON.parse(JSON.stringify(rows)), [
  { academicLevel: 'CAF', subjectCode: 'CAF 3', subjectName: 'Digital Literacy', chapterCode: 'CAF3-01', chapterNumber: 1, chapterName: 'First chapter' },
  { academicLevel: 'CAF', subjectCode: 'CAF 3', subjectName: 'Digital Literacy', chapterCode: 'CAF3-02', chapterNumber: 2, chapterName: 'Updated chapter name' }
]);

console.log('Question Bank template catalogue checks passed.');
