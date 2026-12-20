-- Server-side AI RPC execution hardening (MizanAssess)
-- IMPORTANT: Review against the live Supabase migration ledger before applying.
-- Only authenticated Edge Functions using supabaseAdmin/service_role invoke these RPCs.
-- Direct client EXECUTE grants permit bypassing the authenticated Edge Function guards.
-- Do not replace the definer functions or disable RLS as part of this change.

begin;

revoke execute on function public.claim_attempt_ai_marking(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.claim_attempt_ai_transcription(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.complete_attempt_ai_marking(bigint, uuid, jsonb, text, text, text, integer, integer, numeric, bigint[])
  from public, anon, authenticated;
revoke execute on function public.save_attempt_ai_transcripts(bigint, uuid, jsonb)
  from public, anon, authenticated;

-- Preserve the server-side workflows invoked by mark-attempt and transcribe-attempt.
grant execute on function public.claim_attempt_ai_marking(uuid, uuid) to service_role;
grant execute on function public.claim_attempt_ai_transcription(uuid, uuid) to service_role;
grant execute on function public.complete_attempt_ai_marking(bigint, uuid, jsonb, text, text, text, integer, integer, numeric, bigint[]) to service_role;
grant execute on function public.save_attempt_ai_transcripts(bigint, uuid, jsonb) to service_role;


-- Abort the whole migration if any privileged RPC remains executable by browsers,
-- or the service role loses its permission.
do $verify_rpc_permissions$
declare
  rpc regprocedure;
begin
  foreach rpc in array array[
    'public.claim_attempt_ai_marking(uuid,uuid)'::regprocedure,
    'public.claim_attempt_ai_transcription(uuid,uuid)'::regprocedure,
    'public.complete_attempt_ai_marking(bigint,uuid,jsonb,text,text,text,integer,integer,numeric,bigint[])'::regprocedure,
    'public.save_attempt_ai_transcripts(bigint,uuid,jsonb)'::regprocedure
  ] loop
    if has_function_privilege('anon',rpc::oid,'EXECUTE')
       or has_function_privilege('authenticated',rpc::oid,'EXECUTE')
       or not has_function_privilege('service_role',rpc::oid,'EXECUTE') then
      raise exception 'Unsafe AI RPC EXECUTE privileges remain on %',rpc;
    end if;
  end loop;
end;
$verify_rpc_permissions$;

commit;
