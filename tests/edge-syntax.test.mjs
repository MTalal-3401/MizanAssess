import {test} from 'node:test';
import {readdirSync,readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {join} from 'node:path';
function visit(path){for(const entry of readdirSync(path,{withFileTypes:true})){const p=join(path,entry.name);if(entry.isDirectory())visit(p);else if(p.endsWith('.ts'))test(p,()=>{stripTypeScriptTypes(readFileSync(p,'utf8'),{mode:'strip'});});}}
visit('supabase/functions');
