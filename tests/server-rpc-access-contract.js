const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261010143000_restrict_ai_server_rpc_execution.sql'), 'utf8')
  .toLowerCase().replace(/\s+/g, ' ');

const protectedSignatures = [
  'public.claim_attempt_ai_marking(uuid, uuid)',
  'public.claim_attempt_ai_transcription(uuid, uuid)',
  'public.complete_attempt_ai_marking(bigint, uuid, jsonb, text, text, text, integer, integer, numeric, bigint[])',
  'public.save_attempt_ai_transcripts(bigint, uuid, jsonb)'
];

for (const signature of protectedSignatures) {
  assert.ok(sql.includes('revoke execute on function ' + signature + ' from public, anon, authenticated;'), 'Missing browser-role revocation: ' + signature);
  assert.ok(sql.includes('grant execute on function ' + signature + ' to service_role;'), 'Missing Edge Function service-role grant: ' + signature);
}

console.log('AI server-only RPC access contract passed.');
