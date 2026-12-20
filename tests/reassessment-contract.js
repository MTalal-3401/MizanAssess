const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const pilotMigration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20260903134557_pilot_v1_units_concepts_auto_assignment.sql'), 'utf8');

assert.doesNotMatch(index, /assets\/js\/reassessment-policy\.js/, 'Retired reassessment UI must not load.');
assert.doesNotMatch(index, /assets\/js\/reassessment-service-policy\.js/, 'Retired reassessment service overlay must not load.');
assert.match(pilotMigration, /revoke\s+execute\s+on\s+function\s+public\.request_attempt_reassessment\(uuid,\s*text\)\s+from\s+anon,\s*authenticated,\s*public/i, 'Authenticated students must not be able to call the reassessment RPC.');
assert.match(pilotMigration, /historical columns\/functions for/i, 'Historical reassessment data structures should be retained rather than destructively dropped.');

console.log('Pilot v1 reassessment retirement checks passed.');
