// Trusted terminal only. Never import this file into a browser or use it against a hosted project.
const origin='http://127.0.0.1:54321';
export async function createLocalAuthUser({key,username,email,password,role='admin',displayName=username}){
 if(!key||typeof password!=='string'||password.length<12) throw Error('Provide the local service key and a password of at least 12 characters.');
 if(!/^[a-z0-9_-]{3,32}$/i.test(username)||!['student','teacher','admin'].includes(role))throw Error('Invalid account identifier or role.');
 const headers={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
 const response=await fetch(origin+'/auth/v1/admin/users',{method:'POST',headers,body:JSON.stringify({email,password,email_confirm:true,app_metadata:{role,student_number:role==='student'?username:undefined},user_metadata:{username,display_name:displayName,must_change_password:false}})});
 if(!response.ok)throw Error('Local Auth account creation failed (HTTP '+response.status+').');
 const user=await response.json();
 if(!/^[a-f0-9-]{36}$/i.test(user.id))throw Error('Local Auth did not return a user ID.');
 try{
  // Auth insertion triggers may run before trusted app metadata is applied.
  // Explicitly write and verify the authoritative profile using only the local service credential.
  const profile=await fetch(origin+'/rest/v1/profiles?on_conflict=user_id',{
   method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates,return=representation'},
   body:JSON.stringify({user_id:user.id,username,display_name:displayName,role,student_number:role==='student'?username:null,active:true})
  });
  if(!profile.ok)throw Error('Local profile creation failed (HTTP '+profile.status+').');
  const rows=await profile.json();
  if(rows.length!==1||rows[0].role!==role||rows[0].active!==true)throw Error('Local profile role verification failed.');
  return {id:user.id,email,username,role};
 }catch(error){
  const cleanup=await fetch(origin+'/auth/v1/admin/users/'+user.id,{method:'DELETE',headers});
  if(!cleanup.ok)throw Error('Profile setup failed and cleanup requires local Studio review.');
  throw error;
 }
}
