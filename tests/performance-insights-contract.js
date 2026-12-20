const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const policy = fs.readFileSync(path.join(root, 'assets', 'js', 'performance-insights-policy.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'assets', 'css', 'performance-insights-policy.css'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'supabase', 'migrations', '20260829170505_weekly_ai_insight_refresh.sql'), 'utf8');
const worker = fs.readFileSync(path.join(root, 'supabase', 'functions', 'refresh-ai-summaries', 'index.ts'), 'utf8');

assert.match(index, /assets\/js\/performance-insights-policy\.js/, 'Live performance insight policy must load after the app.');
assert.match(index, /assets\/css\/performance-insights-policy\.css/, 'Compact performance insight styling must be loaded.');
assert.match(policy, /generate-ai-summary/, 'Student insight UI must call the authenticated summary endpoint.');
assert.match(policy, /Refresh insight/, 'Students must have a manual insight refresh control.');
assert.match(policy, /ai-insight-actions/, 'Long next-focus guidance must render as scannable focus items.');
assert.match(styles, /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(250px,\s*1fr\)\)/, 'Insight focus items should use responsive compact columns.');
assert.doesNotMatch(policy, /Automatically refreshed after meaningful result changes/i, 'Internal automatic-refresh copy must not clutter the student UI.');
assert.doesNotMatch(policy, /Weekly safety refresh/i, 'Internal weekly refresh schedule must not clutter the student UI.');
assert.doesNotMatch(policy, /subtree:\s*true/, 'Insight rendering must not reintroduce a self-triggering subtree MutationObserver.');
assert.match(migration, /trg_attempt_ai_summary_refresh/, 'Meaningful result changes must enqueue insight refreshes.');
assert.match(migration, /status not in \('review', 'marked'\)/, 'Only provisional/final assessed results should trigger performance refreshes.');
assert.doesNotMatch(migration, /select cron.schedule\(/i, 'External refresh scheduling must be opt-in.');
assert.match(migration, /ai_summary_refresh_token/, 'Internal worker token must come from Vault.');
assert.match(worker, /x-mam-summary-token/, 'Internal refresh worker must use its dedicated server token.');
assert.match(worker, /claim_ai_summary_refresh_jobs/, 'Worker must claim queued jobs rather than scanning from the browser.');
assert.doesNotMatch(worker, /Access-Control-Allow-Origin/, 'Internal worker must not expose browser CORS access.');

console.log('Performance insight refresh and compact UI contract checks passed.');
