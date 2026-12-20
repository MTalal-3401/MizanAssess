const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const rootEntries = fs.readdirSync(root, { withFileTypes: true });
const visibleRootFiles = rootEntries
  .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
  .map((entry) => entry.name)
  .sort();

assert.deepEqual(
  visibleRootFiles,
  ['CONTRIBUTING.md', 'LICENSE', 'README.md', 'SECURITY.md', 'index.html', 'ocr-lab.html', 'package-lock.json', 'package.json', 'vercel.json'],
  'Only reviewed MizanAssess entrypoints and the Vercel configuration should be visible at the project root.'
);

const expectedFiles = [
  'README.md',
  'LICENSE',
  'docs/QUICKSTART.md',
  'assets/js/runtime-config.js',
  'supabase/config.toml',
  'vercel.json',
  'ocr-lab.html',
  '.gitignore',
  '.github/workflows/ci.yml',
  'assets/css/styles.css',
  'assets/css/prior-attempts-policy.css',
  'assets/js/app.js',
  'assets/js/data.js',
  'assets/js/login-policy.js',
  'assets/js/attempt-report-policy.js',
  'assets/js/handwritten-transcript-policy.js',
  'assets/js/performance-insights-policy.js',
  'assets/js/reassessment-service-policy.js',
  'assets/js/reassessment-policy.js',
  'assets/js/question-bank-import.js',
  'assets/js/supabase-config.js',
  'assets/js/supabase-service.js',
  'supabase/compatibility-check.sql',
  'supabase/functions/cleanup-attempt-files/index.ts',
  'supabase/functions/generate-ai-summary/index.ts',
  'supabase/functions/mark-attempt/index.ts',
  'supabase/functions/transcribe-attempt/index.ts'
];

for (const relativePath of expectedFiles) {
  assert.ok(fs.existsSync(path.join(root, ...relativePath.split('/'))), `${relativePath} must exist.`);
}

assert.equal(
  fs.existsSync(path.join(root, 'supabase', 'schema.sql')),
  false,
  'The misleading supabase/schema.sql compatibility filename must not return.'
);

const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const localReferences = [...index.matchAll(/(?:href|src)="([^"]+)"/g)]
  .map((match) => match[1])
  .filter((reference) => !/^(?:https?:|data:|#)/i.test(reference));

for (const reference of localReferences) {
  const cleanReference = reference.split(/[?#]/, 1)[0];
  assert.ok(fs.existsSync(path.join(root, ...cleanReference.split('/'))), `index.html reference ${reference} must resolve.`);
}

console.log('Folder layout and index references passed.');
