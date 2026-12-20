'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const edge = fs.readFileSync('supabase/functions/ocr-lab/index.ts','utf8');
const ui = fs.readFileSync('ocr-lab.html','utf8');
const client = fs.readFileSync('assets/js/teacher-ocr-lab.js','utf8');
const shared = fs.readFileSync('supabase/functions/_shared/openai-config.ts','utf8');
const marker = fs.readFileSync('supabase/functions/mark-attempt/index.ts','utf8');
const productionOcr = fs.readFileSync('supabase/functions/transcribe-attempt/index.ts','utf8');

assert.match(edge,/withSupabase\(\{auth:"user"\}/,'Teacher OCR needs JWT.');
assert.match(edge,/\["teacher","admin"\]\.includes\(p\.data\.role\)/,'No student access.');
assert.match(edge,/const \{apiKey,baseUrl\}=getOpenAIConfig\(\);/,'Keep provider key server-side.');
assert.match(edge,/const model="gpt-6\.3-astra";/,'Experimental tool must select Astra.');
assert.match(edge,/p_model:model/,'Budget usage must account for Astra.');
assert.match(edge,/model,store:false/,'No provider-side response storage.');
assert.match(edge,/p_estimated_cost_usd:0\.50/,'Reserve an estimated Astra request cost.');
assert.match(edge,/estimatedCostUsd:Number\(totalCost\.toFixed\(6\)\)/,'Return cost estimate to teacher.');
assert.match(ui,/GPT-6\.3 Astra/,'OCR page should disclose the model.');
assert.match(client,/estimatedCostUsd/,'OCR page should show approximate cost.');
assert.match(ui,/assets\/js\/teacher-ocr-lab\.js/,'OCR page must load reviewed JS.');
assert.match(client,/client\.functions\.invoke\('ocr-lab'/,'OCR UI should use secured function.');
assert.match(shared,/gpt-6\.1-terra/,'Global LMS model default must remain unchanged.');
assert.match(marker,/getOpenAIConfig\(\)/,'Main marking pipeline must keep its model selection.');
assert.match(productionOcr,/OPENAI_OCR_PRIMARY_MODEL/,'Main transcription model config must remain unchanged.');

const start = edge.indexOf('function cost(');
const end = edge.indexOf('\nexport default',start);
assert(start>0 && end>start,'Cost calculator not found.');
const functionSource = edge.slice(start,end)
  .replace('usage:any, model:string','usage, model')
  .replace('const rates: Record<string, [number, number]>','const rates');
assert(!/OPENAI_INPUT_COST_PER_MILLION/.test(functionSource),
  'Legacy shared price overrides must not undercount Astra.');
const context = {};
vm.createContext(context);
vm.runInContext(functionSource+'\nthis.calculate=cost;', context);
const actual=context.calculate({
  input_tokens:1000,
  output_tokens:100,
  input_tokens_details:{cached_tokens:250}
},'gpt-6.3-astra');
assert(Math.abs(actual-0.0101)<1e-12,'Astra cost should count cached input at its lower price and all output tokens.');
assert(Math.abs(context.calculate({input_tokens:1000,output_tokens:100},'gpt-6.3-astra')-0.012)<1e-12);
console.log('Astra OCR Lab: teacher auth, dedicated model, cost with caching, UI and unchanged LMS marking settings passed.');
