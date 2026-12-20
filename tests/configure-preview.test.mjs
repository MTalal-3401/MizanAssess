import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, copyFileSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
test('config generator refuses nonpublic credentials and unsafe origins',()=>{
  const cwd=mkdtempSync(join(tmpdir(),'mizan-config-'));
  try {
    mkdirSync(join(cwd,'assets/js'),{recursive:true});
    copyFileSync('vercel.json',join(cwd,'vercel.json'));
    const script=resolve('scripts/setup/configure.mjs');
    const run=(url,key)=>spawnSync(process.execPath,[script],{cwd,env:{...process.env,MIZAN_SUPABASE_URL:url,MIZAN_SUPABASE_PUBLISHABLE_KEY:key},encoding:'utf8'});
    assert.notEqual(run('https://example.org','sb_publishable_demo').status,0);
    assert.notEqual(run('https://fake.supabase.co','sb_secret_demo').status,0);
    assert.notEqual(run('https://fake.supabase.co/x','sb_publishable_demo').status,0);
    assert.equal(run('http://127.0.0.1:54321','sb_publishable_demo').status,0);
    const generated=readFileSync(join(cwd,'assets/js/runtime-config.js'),'utf8');
    assert.match(generated,/127\.0\.0\.1:54321/);
    assert.match(readFileSync(join(cwd,'vercel.json'),'utf8'),/connect-src 'self' http:\/\/127\.0\.0\.1:54321 ws:\/\/127\.0\.0\.1:54321/);
  } finally {rmSync(cwd,{recursive:true,force:true});}
});
