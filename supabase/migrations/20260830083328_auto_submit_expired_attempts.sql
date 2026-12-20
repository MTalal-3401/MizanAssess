-- Automatically submit timed assessments when the authoritative due_at passes.
-- Records the submission reason, freezes the latest saved answers, marks MCQs,
-- and runs a database-side sweep every minute so browser availability is irrelevant.

alter table public.attempts
  add column submission_reason text;

create or replace function private.prepare_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_marks numeric(8,2);
  privileged boolean;
  reassessment_request boolean;
  timeout_transition boolean;
  legacy_reason_backfill boolean;
begin
  privileged := coalesce((select auth.jwt() ->> 'role') = 'service_role', false)
    or (select private.is_staff());

  if tg_op = 'INSERT' then
    select a.total_marks into assessment_marks
    from public.assessments a
    where a.id = new.assessment_id;
    new.max_marks := assessment_marks;
    new.status := 'in_progress';
    new.awarded_marks := null;
    new.final_mark_source := null;
    new.submitted_at := null;
    new.submission_reason := null;
    new.marked_at := null;
    new.marked_by := null;
    new.examiner_comment := null;
    new.updated_at := now();
    return new;
  end if;

  if not privileged then
    legacy_reason_backfill := (
      old.submission_reason is null
      and new.submission_reason = 'student_submit'
      and (to_jsonb(new) - 'submission_reason' - 'updated_at')
          = (to_jsonb(old) - 'submission_reason' - 'updated_at')
    );

    if legacy_reason_backfill then
      new.updated_at := now();
      return new;
    end if;

    reassessment_request := (
      old.status = 'marked'
      and old.final_mark_source = 'ai'
      and old.reassessment_status is null
      and new.status = 'marked'
      and new.final_mark_source = 'ai'
      and new.awarded_marks is not distinct from old.awarded_marks
      and new.submitted_at is not distinct from old.submitted_at
      and new.submission_reason is not distinct from old.submission_reason
      and new.marked_at is not distinct from old.marked_at
      and new.marked_by is not distinct from old.marked_by
      and new.examiner_comment is not distinct from old.examiner_comment
      and new.ai_marked_at is not distinct from old.ai_marked_at
      and new.ai_report is not distinct from old.ai_report
      and new.reassessment_status = 'pending'
      and new.reassessment_requested_at is not null
      and new.reassessment_completed_at is null
      and new.reassessment_completed_by is null
    );

    timeout_transition := (
      old.status = 'in_progress'
      and new.status in ('submitted', 'marked')
      and new.submission_reason = 'time_expired'
      and old.due_at <= now()
    );

    new.assessment_id := old.assessment_id;
    new.student_id := old.student_id;
    new.started_at := old.started_at;
    new.due_at := old.due_at;
    new.max_marks := old.max_marks;

    if reassessment_request then
      new.status := old.status;
      new.awarded_marks := old.awarded_marks;
      new.final_mark_source := old.final_mark_source;
      new.submitted_at := old.submitted_at;
      new.submission_reason := old.submission_reason;
      new.marked_at := old.marked_at;
      new.marked_by := old.marked_by;
      new.examiner_comment := old.examiner_comment;
      new.ai_marked_at := old.ai_marked_at;
      new.ai_report := old.ai_report;
      new.reassessment_status := 'pending';
      new.reassessment_completed_at := null;
      new.reassessment_completed_by := null;
    else
      if new.status not in ('in_progress', 'submitted', 'marked') then
        raise exception 'Students cannot set a marking status';
      end if;

      if new.status = 'in_progress' then
        new.awarded_marks := null;
        new.final_mark_source := null;
        new.submitted_at := old.submitted_at;
        new.submission_reason := old.submission_reason;
        new.marked_at := null;
        new.marked_by := null;
        new.examiner_comment := null;
      elsif new.status = 'submitted' then
        new.awarded_marks := null;
        new.final_mark_source := null;
        new.submitted_at := coalesce(
          old.submitted_at,
          case when timeout_transition then old.due_at else now() end
        );
        new.submission_reason := coalesce(
          old.submission_reason,
          case when timeout_transition then 'time_expired' else 'student_submit' end
        );
        new.marked_at := null;
        new.marked_by := null;
        new.examiner_comment := null;
      elsif new.status = 'marked' then
        if new.awarded_marks is null or new.final_mark_source is distinct from 'rules' then
          raise exception 'A rules-marked attempt requires a valid mark';
        end if;
        new.submitted_at := coalesce(
          old.submitted_at,
          case when timeout_transition then old.due_at else now() end
        );
        new.submission_reason := coalesce(
          old.submission_reason,
          case when timeout_transition then 'time_expired' else 'student_submit' end
        );
        new.marked_at := coalesce(old.marked_at, now());
        new.marked_by := null;
        new.examiner_comment := 'Multiple-choice answers were marked automatically.';
      end if;
    end if;
    new.updated_at := now();
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

update public.attempts
set submission_reason = 'student_submit'
where status <> 'in_progress'
  and submitted_at is not null
  and submission_reason is null;

alter table public.attempts
  add constraint attempts_submission_reason_check
    check (submission_reason is null or submission_reason in ('student_submit', 'time_expired')),
  add constraint attempts_submission_reason_state_check
    check (
      (status = 'in_progress' and submission_reason is null)
      or (status <> 'in_progress' and submission_reason is not null)
    );

create or replace function public.submit_attempt(p_attempt_public_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_written_count integer;
  v_auto_marks numeric(8,2);
  v_final_status text;
begin
  if v_student is null then
    raise exception 'Authentication is required';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id and at.student_id = v_student
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'in_progress' then
    return private.build_attempt_payload(v_attempt.id);
  end if;

  insert into public.attempt_answers (
    attempt_id, question_id, question_version_id, locked_at
  )
  select v_attempt.id, aq.question_id, aq.question_version_id, now()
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
      locked_at = coalesce(aa.locked_at, now()),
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
      submitted_at = now(),
      submission_reason = 'student_submit',
      awarded_marks = case when v_written_count = 0 then v_auto_marks else null end,
      final_mark_source = case when v_written_count = 0 then 'rules' else null end,
      marked_at = case when v_written_count = 0 then now() else null end,
      marked_by = null,
      examiner_comment = case when v_written_count = 0
        then 'Multiple-choice answers were marked automatically.' else null end,
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student,
    'attempt_submitted',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_attempt.assessment_id,
      'submittedAt', v_attempt.submitted_at,
      'submissionReason', v_attempt.submission_reason,
      'status', v_attempt.status,
      'autoMarks', case when v_written_count = 0 then v_auto_marks else null end
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

revoke all on function public.submit_attempt(uuid) from public, anon, authenticated;
grant execute on function public.submit_attempt(uuid) to authenticated;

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
      attempt_id, question_id, question_version_id, locked_at
    )
    select v_attempt.id, aq.question_id, aq.question_version_id, v_attempt.due_at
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

select cron.schedule(
  'mizanassess-expire-attempts',
  '* * * * *',
  'select private.sweep_expired_attempts(100);'
);

-- Remediate any attempt that was already overdue when this migration was deployed.
select private.sweep_expired_attempts(500);
