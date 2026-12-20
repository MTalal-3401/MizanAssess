-- Correct the timeout sweep so MCQ marks are calculated before answer rows become locked.
-- Also repairs only missing MCQ marks on timeout-submitted attempts created by the
-- immediately preceding expiry migration; written answer content is untouched.

create or replace function private.sweep_expired_attempts(p_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_written_count integer;
  v_auto_marks numeric(8,2);
  v_final_status text;
  v_count integer := 0;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'Expiry sweep limit must be between 1 and 1000';
  end if;

  for v_attempt in
    select at.*
    from public.attempts at
    where at.status = 'in_progress'
      and at.due_at <= now()
    order by at.due_at, at.id
    for update skip locked
    limit p_limit
  loop
    insert into public.attempt_answers (
      attempt_id, question_id, question_version_id
    )
    select v_attempt.id, aq.question_id, aq.question_version_id
    from public.assessment_questions aq
    where aq.assessment_id = v_attempt.assessment_id
    on conflict (attempt_id, question_version_id) do nothing;

    update public.attempt_answers aa
    set auto_awarded_marks = case
          when qv.question_type = 'mcq' then
            case when aa.selected_option = qvs.correct_option
              then coalesce(aq.marks_override, qv.marks) else 0 end
          else null
        end,
        locked_at = coalesce(aa.locked_at, v_attempt.due_at),
        updated_at = now()
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    left join public.question_version_solutions qvs on qvs.question_version_id = qv.id
    where aa.attempt_id = v_attempt.id
      and aq.assessment_id = v_attempt.assessment_id
      and aq.question_version_id = aa.question_version_id;

    select count(*) filter (where qv.question_type <> 'mcq')
    into v_written_count
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id;

    select coalesce(sum(aa.auto_awarded_marks), 0)
    into v_auto_marks
    from public.attempt_answers aa
    where aa.attempt_id = v_attempt.id;

    v_final_status := case when v_written_count = 0 then 'marked' else 'submitted' end;

    update public.attempts
    set status = v_final_status,
        submitted_at = v_attempt.due_at,
        submission_reason = 'time_expired',
        awarded_marks = case when v_written_count = 0 then v_auto_marks else null end,
        final_mark_source = case when v_written_count = 0 then 'rules' else null end,
        marked_at = case when v_written_count = 0 then now() else null end,
        marked_by = null,
        examiner_comment = case when v_written_count = 0
          then 'Multiple-choice answers were marked automatically.' else null end,
        updated_at = now()
    where id = v_attempt.id;

    insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
    values (
      null,
      'attempt_auto_submitted',
      'attempt',
      v_attempt.public_id::text,
      jsonb_build_object(
        'studentId', v_attempt.student_id,
        'assessmentId', v_attempt.assessment_id,
        'dueAt', v_attempt.due_at,
        'submittedAt', v_attempt.due_at,
        'submissionReason', 'time_expired',
        'status', v_final_status,
        'autoMarks', case when v_written_count = 0 then v_auto_marks else null end
      )
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

revoke all on function private.sweep_expired_attempts(integer) from public, anon, authenticated;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);

update public.attempt_answers aa
set auto_awarded_marks = case
      when aa.selected_option = qvs.correct_option
        then coalesce(aq.marks_override, qv.marks)
      else 0
    end,
    updated_at = now()
from public.attempts at
join public.assessment_questions aq on aq.assessment_id = at.assessment_id
join public.question_versions qv on qv.id = aq.question_version_id and qv.question_type = 'mcq'
left join public.question_version_solutions qvs on qvs.question_version_id = qv.id
where aa.attempt_id = at.id
  and aa.question_version_id = aq.question_version_id
  and at.submission_reason = 'time_expired'
  and aa.auto_awarded_marks is null;
