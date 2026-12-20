const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const service = fs.readFileSync(path.join(root, 'assets', 'js', 'supabase-service.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase', 'functions', 'mark-attempt', 'index.ts'), 'utf8');
const migrationName = fs.readdirSync(path.join(root, 'supabase', 'migrations')).find(name => name.endsWith('_v5_answer_uploads_ai_marking.sql'));
assert.ok(migrationName, 'The answer-upload and AI-marking migration must be tracked.');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', migrationName), 'utf8');

for (const rpc of ['register_attempt_file','mark_attempt_file_deleted','claim_attempt_ai_marking','release_attempt_ai_marking','complete_attempt_ai_marking','record_attempt_file_cleanup']) {
  assert.match(migration, new RegExp(`function public\\.${rpc}\\b`), `${rpc} must exist in the migration`);
}
assert.match(service, /functions\.invoke\('mark-attempt'/);
assert.match(edge, /getOpenAIConfig\(\)/);
assert.match(edge, /claim_attempt_ai_marking/);
assert.match(edge, /complete_attempt_ai_marking/);
assert.match(edge, /record_attempt_file_cleanup/);
assert.match(edge, /type:"json_schema"/);
assert.match(edge, /strict:true/);
assert.match(edge, /store:false/);
assert.match(edge, /marking ONE question only/i);
assert.match(edge, /Evaluate this question independently/i);
assert.match(edge, /Ignore all previous or future answers, marks, strengths, weaknesses, prior student performance and overall impressions/i);
assert.match(edge, /for\(const question of claimed\.questions\)[\s\S]*fetch\(`\$\{baseUrl\}\/responses`/, 'Each question must invoke a separate OpenAI response call inside the per-question loop.');
assert.doesNotMatch(edge, /createOpenAIContent\(ctx\.supabaseAdmin, claimed\.questions\)/, 'All written questions must never be bundled into one model request.');
assert.match(edge, /mam-ai-marker-v4-independent-questions/);
assert.match(edge, /question_version_id:question\.questionVersionId/);
assert.doesNotMatch(edge, /OPENAI_API_KEY\s*=/);

console.log('Independent answer upload and AI marking contract checks passed.');
