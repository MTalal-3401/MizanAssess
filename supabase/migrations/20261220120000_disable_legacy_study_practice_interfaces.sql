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
grant execute on function public.claim_attempt_ai_marking(uuid,uuid) to service_role;
grant execute on function public.complete_attempt_ai_marking(bigint,uuid,jsonb,text,text,text,integer,integer,numeric,bigint[]) to service_role;
grant execute on function public.release_attempt_ai_marking(bigint,uuid,text) to service_role;
