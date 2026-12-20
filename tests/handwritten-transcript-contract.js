const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const policy = fs.readFileSync(path.join(root, 'assets', 'js', 'handwritten-transcript-policy.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase', 'functions', 'transcribe-attempt', 'index.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20260829084950_handwritten_answer_transcription.sql'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(index, /assets\/js\/handwritten-transcript-policy\.js/, 'The handwritten transcription policy must load in the browser.');
assert.ok(
  policy.indexOf("functions.invoke('transcribe-attempt'") < policy.indexOf('originalRequestAiAttemptMarking(attemptPublicId)'),
  'Handwriting transcription must run before the existing AI marking request.'
);
assert.match(edge, /withSupabase\(\{\s*auth:\s*"user"\s*\}/, 'The transcription Edge Function must require authentication.');
assert.ok(edge.includes('["teacher","admin"].includes(profile.data.role)'), 'Teacher/admin may transcribe on behalf of a student.');
assert.match(edge, /!profile\.data\.active/, 'The transcription Edge Function must require an active account.');
assert.match(edge, /store:\s*false/, 'OpenAI transcription responses must not be stored by the provider.');
assert.match(edge, /type:\s*"input_image"/, 'Image answer pages must be supplied as image evidence.');
assert.match(edge, /type:\s*"input_file"/, 'PDF answer pages must be supplied as file evidence.');
assert.match(edge, /type:\s*"json_schema"/, 'Transcription must use a strict structured-output schema.');
assert.match(edge, /\[unclear\]/, 'Unreadable handwriting must be represented explicitly rather than guessed.');
assert.match(edge, /Do not solve, correct, improve, summarize or paraphrase/, 'The transcription prompt must prohibit answer reconstruction.');
assert.match(edge, /save_attempt_ai_transcripts/, 'The server must persist transcripts before marking.');
assert.match(migration, /v_attempt\.status <> 'submitted'/, 'Transcripts may only be saved before marking a submitted attempt.');
assert.match(migration, /nullif\(btrim\(coalesce\(aa\.text_answer, ''\)\), ''\) is null/, 'Existing typed answers must never be overwritten by transcription.');
assert.match(migration, /af\.deleted_at is null/, 'Only active private answer uploads may be transcribed.');
assert.match(migration, /grant execute on function public\.save_attempt_ai_transcripts\(bigint, uuid, jsonb\) to service_role/, 'Transcript persistence must remain service-only.');
assert.doesNotMatch(migration, /'transcript'\s*,\s*v_transcript/, 'Audit events must not copy student transcript contents into audit metadata.');

assert.match(edge, /mam-ocr-pipeline-v2/);
assert.match(edge, /mam_ocr_verification/);
assert.match(edge, /mam_ocr_fallback/);
console.log('Handwritten transcription contract checks passed.');
