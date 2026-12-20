const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const policy = fs.readFileSync(path.join(root, 'assets', 'js', 'subject-modules-policy.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20260903141623_subject_modules_hierarchy.sql'), 'utf8');

assert.match(index, /assets\/js\/subject-modules-policy\.js/, 'Subject modules policy must be loaded in production.');
assert.match(policy, /\['subjects','Subjects'\]/, 'Teacher navigation must contain a dedicated Subjects page.');
assert.match(policy, /Subject → Module → Unit → Concept/, 'Subject management must expose the complete academic hierarchy.');
assert.match(policy, /renderQuestionBankOnly/, 'Question Bank must have its own catalogue-free renderer.');
assert.doesNotMatch(policy, /renderCatalogManager\(\)/, 'Question Bank must not render the old catalogue manager.');
assert.match(policy, /Module Code/, 'Question Bank template must include Module Code.');
assert.match(policy, /Module .* does not match Unit/, 'Import validation must enforce Module/Unit consistency.');

assert.match(migration, /create table if not exists public\.subject_modules/);
assert.match(migration, /foreign key \(module_id, subject_id\) references public\.subject_modules\(id, subject_id\)/);
assert.match(migration, /alter table public\.chapters alter column module_id set not null/);
assert.match(migration, /alter table public\.questions add column if not exists module_id/);
assert.match(migration, /alter table public\.question_versions add column if not exists module_id/);
assert.match(migration, /sync_question_versions_module/);
assert.match(migration, /alter table public\.subject_modules enable row level security/);
assert.match(migration, /staff update subject modules/);

console.log('Subject module hierarchy checks passed.');
