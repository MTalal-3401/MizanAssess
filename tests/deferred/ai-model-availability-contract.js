'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const config = fs.readFileSync('supabase/functions/_shared/openai-config.ts', 'utf8');
const marker = fs.readFileSync('supabase/functions/mark-attempt/index.ts', 'utf8');
const ocr = fs.readFileSync('supabase/functions/transcribe-attempt/index.ts', 'utf8');
const teacher = fs.readFileSync('supabase/functions/generate-teacher-student-summary/index.ts', 'utf8');
const performance = fs.readFileSync('supabase/functions/_shared/performance-summary.ts', 'utf8');
const mcq = fs.readFileSync('supabase/functions/_shared/mcq-report.ts', 'utf8');

const converted = config
  .replace(/export function/g, 'function')
  .replace('requested: string | null | undefined', 'requested')
  .replace('const legacy: Record<string, string>', 'const legacy')
  .concat('\nthis.resolveOpenAIModel = resolveOpenAIModel; this.getOpenAIConfig = getOpenAIConfig;');
const vars = new Map([['OPENAI_API_KEY', 'test-token-only'], ['OPENAI_MODEL', 'gpt-5-mini']]);
const ctx = { Deno: { env: { get: name => vars.get(name) } } };
vm.createContext(ctx);
vm.runInContext(converted, ctx);
assert.equal(ctx.getOpenAIConfig().model, 'gpt-6.1-terra',
  'Stale production OPENAI_MODEL must not be sent to provider again');
assert.equal(ctx.resolveOpenAIModel('gpt-5.6-terra'), 'gpt-6.1-terra');
assert.equal(ctx.resolveOpenAIModel('gpt-5.6-sol'), 'gpt-6.2-sol');
assert.equal(ctx.resolveOpenAIModel(null), 'gpt-6.1-terra');
assert.equal(ctx.resolveOpenAIModel('gpt-6-luna'), 'gpt-6-luna',
  'Explicitly configured supported models must be preserved');
assert.equal(ctx.resolveOpenAIModel('gpt-6.2-sol'), 'gpt-6.2-sol');
assert.equal(ctx.getOpenAIConfig().apiKey, 'test-token-only');
vars.delete('OPENAI_API_KEY');
assert.throws(() => ctx.getOpenAIConfig(), /not configured/i,
  'Missing API credentials must still fail closed');

assert.match(marker, /model_not_found/);
assert.match(marker, /openai_model_unavailable/);
assert.match(marker, /requestId:response\.headers\.get\("x-request-id"\)/,
  'Marking must log safe provider status and request IDs for debugging');
assert.match(marker, /model==="gpt-6.1-terra"\?1/);
assert.match(marker, /model==="gpt-6.1-terra"\?5/);
assert.match(ocr, /import \{ resolveOpenAIModel \} from "\.\.\/_shared\/openai-config\.ts"/);
assert.match(ocr, /OPENAI_OCR_PRIMARY_MODEL/);
assert.match(ocr, /OPENAI_OCR_FALLBACK_MODEL/);
assert.match(ocr, /"gpt-6.1-terra"/);
assert.match(ocr, /"gpt-6.2-sol"/);
assert.match(ocr, /model_not_found/);
assert.match(teacher, /getOpenAIConfig\(\)/);
assert.match(performance, /getOpenAIConfig\(\)/);
assert.match(mcq, /getOpenAIConfig\(\)/);
assert.doesNotMatch(marker + ocr, /OPENAI_API_KEY\s*=/);
console.log('AI model configuration and unavailable-model diagnostics passed.');
