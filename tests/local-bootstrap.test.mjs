import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createLocalAuthUser} from '../scripts/setup/local-auth-user.mjs';
test('trusted terminal bootstrap verifies the database role, and removes incomplete Auth accounts',async()=>{
 const requests=[];
 const id='a0000000-0000-4000-8000-000000000001';
 const original=globalThis.fetch;
 try{
  globalThis.fetch=async(url,options)=>{
   requests.push({url,options});
   assert(url.startsWith('http://127.0.0.1:54321/'));
   if(url.endsWith('/auth/v1/admin/users'))return Response.json({id});
   return Response.json([{user_id:id,role:'admin',active:true}]);
  };
  const user=await createLocalAuthUser({key:'synthetic-key',username:'fixture-admin',email:'fixture-admin@candidate.invalid',password:'synthetic-password',role:'admin'});
  assert.equal(user.role,'admin');assert.equal(requests.length,2);
  assert.equal(JSON.parse(requests[1].options.body).role,'admin');
  globalThis.fetch=async(url,options)=>{
   if(options.method==='DELETE'){requests.push({url,options});return new Response(null,{status:204});}
   if(url.endsWith('/auth/v1/admin/users'))return Response.json({id});
   return Response.json([{user_id:id,role:'student',active:true}]);
  };
  await assert.rejects(()=>createLocalAuthUser({key:'synthetic-key',username:'fixture-admin',email:'fixture-admin@candidate.invalid',password:'synthetic-password',role:'admin'}),/role verification/);
  assert.equal(requests.at(-1).options.method,'DELETE');
 }finally{globalThis.fetch=original;}
});
