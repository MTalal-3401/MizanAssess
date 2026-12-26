import { createLocalAuthUser } from './local-auth-user.mjs';
const account=await createLocalAuthUser({
 key:process.env.LOCAL_SUPABASE_ADMIN_KEY,
 username:process.env.LOCAL_MIZAN_ADMIN_ID||'examiner',
 email:process.env.LOCAL_MIZAN_ADMIN_EMAIL||'examiner@candidate.invalid',
 password:process.env.LOCAL_MIZAN_ADMIN_PASSWORD,
 role:'admin',
 displayName:'Local Examiner'
});
console.log('Created and verified local administrator:',account.id);
