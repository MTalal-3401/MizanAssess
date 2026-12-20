const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const policy = fs.readFileSync(path.resolve(__dirname, '..', 'assets', 'js', 'login-policy.js'), 'utf8');
const index = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

assert.match(index, /assets\/js\/app\.js[\s\S]*assets\/js\/login-policy\.js/, 'Login policy must load after app.js so it can harden the rendered login flow.');
assert.match(policy, /label\.textContent = 'Candidate ID'/, 'Student Login must display Candidate ID rather than email terminology.');
assert.match(policy, /\^\[a-z0-9_-\]\{3,32\}\$/, 'Student identifiers must be limited to the Candidate ID format.');
assert.match(policy, /service\.signInStudent = async/, 'The frontend Supabase student sign-in method must also enforce Candidate ID-only input.');
assert.match(policy, /event\.stopImmediatePropagation\(\)/, 'Invalid student identifiers must be blocked before the existing submit handler runs.');
assert.doesNotMatch(policy, /@lms\.com/, 'The login policy must not expose the synthetic authentication email to students.');
assert.match(policy, /observe\(app, \{ childList: true \}\)/, 'The login observer must watch only top-level app re-renders.');
assert.doesNotMatch(policy, /subtree:\s*true/, 'The login observer must not observe its own subtree mutations.');
assert.match(policy, /label\.textContent !== 'Candidate ID'/, 'Login label updates must be idempotent to avoid mutation loops.');
assert.match(policy, /if \(scheduled\) return;/, 'Observer callbacks must be coalesced rather than repeatedly re-entering the policy.');

console.log('Candidate ID-only Student Login checks passed.');
