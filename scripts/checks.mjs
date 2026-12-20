import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
let fails=0,total=0;
function run(args){total++;const result=spawnSync(process.execPath,args,{encoding:'utf8'});if(result.status!==0){fails++;console.error('FAIL',args.join(' '));console.error((result.stderr||result.stdout||'').split('\n').slice(0,7).join('\n'));} else console.log('PASS',args.join(' '));}
for(const f of readdirSync('assets/js').filter(f=>f.endsWith('.js')))run(['--check','assets/js/'+f]);
for(const f of readdirSync('tests').filter(f=>/\.(js|mjs)$/.test(f)))run(f.endsWith('.mjs')?['--test','tests/'+f]:['tests/'+f]);
console.log(`${total-fails}/${total} passed; ${fails} failed`);process.exitCode=fails?1:0;
