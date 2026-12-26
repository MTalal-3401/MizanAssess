-- MizanAssess initial release: no direct access to provisional report bodies.
-- Standalone reading/practice migrations were removed from this unreleased baseline.
revoke select on public.attempts from public, anon, authenticated;
grant select (id, public_id, assessment_id, student_id, status, started_at, due_at,
  submitted_at, marked_at, marked_by, examiner_comment, awarded_marks, max_marks,
  final_mark_source, ai_marked_at, reassessment_status, reassessment_requested_at,
  reassessment_reason, reassessment_completed_at, reassessment_completed_by, updated_at)
  on public.attempts to authenticated;
-- Explicitly restrict service-only RPCs even on deployments with permissive defaults.
revoke execute on function public.claim_attempt_ai_marking(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.complete_attempt_ai_marking(bigint,uuid,jsonb,text,text,text,integer,integer,numeric,bigint[]) from public, anon, authenticated;
revoke execute on function public.release_attempt_ai_marking(bigint,uuid,text) from public, anon, authenticated;
revoke execute on function public.claim_attempt_ai_marking(uuid,uuid) from service_role;
revoke execute on function public.complete_attempt_ai_marking(bigint,uuid,jsonb,text,text,text,integer,integer,numeric,bigint[]) from service_role;
revoke execute on function public.release_attempt_ai_marking(bigint,uuid,text) from service_role;

-- No external model providers, scheduled summaries, or service-only AI APIs.
drop trigger if exists trg_attempt_ai_summary_refresh on public.attempts;
create or replace function private.request_ai_summary_worker(p_source text default 'result_changed')
returns bigint language sql security definer set search_path = '' as $$ select null::bigint $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as signature from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and
      (p.proname ~ '(^|_)ai(_|$)' or p.proname='request_attempt_reassessment')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', f.signature);
  end loop;
end $$;

-- Attempt payload RPCs are the only supported browser path for individual
-- marks and review details; direct table reads bypass release/status masking.
revoke all on public.attempt_answers, public.teacher_reviews, public.ai_markings,
  public.ai_summaries, public.performance_snapshots from public, anon, authenticated;
