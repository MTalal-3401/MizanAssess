import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';

for (const slug of ['mark-attempt','transcribe-attempt','generate-teacher-student-summary','ocr-lab']) {
  test(slug+' rejects paid AI in the preview before accessing DB or provider', async () => {
    const source=readFileSync('supabase/functions/'+slug+'/index.ts','utf8');
    const js=stripTypeScriptTypes(source.replace(/^import .*;\s*$/gm,'')).replace('export default','globalThis.endpoint =');
    const box={Response,console,withSupabase:(_,handler)=>handler,
      fetch:()=>{throw Error('Unexpected paid provider call');},
      Deno:{env:{get:name=>{assert.equal(name,'MIZAN_AI_MODE');return undefined;}}}};
    vm.runInNewContext(js,box);
    const forbidden=new Proxy({}, {get(){throw Error('Unexpected database read/write');}});
    const res=await box.endpoint.fetch(new Request('http://localhost/', {method:'POST'}),{userClaims:{id:'candidate-a'},supabase:forbidden,supabaseAdmin:forbidden});
    assert.equal(res.status,503);
    assert.match(await res.text(),/Paid AI is disabled/);
  });
}
