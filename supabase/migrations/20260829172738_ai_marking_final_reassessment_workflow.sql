alter table public.attempts
  add column if not exists reassessment_status text,
  add column if not exists reassessment_requested_at timestamptz,
  add column if not exists reassessment_reason text,
  add column if not exists reassessment_completed_at timestamptz,
  add column if not exists reassessment_completed_by uuid;

alter table public.attempts
  drop constraint if exists attempts_reassessment_status_check,
  add constraint attempts_reassessment_status_check
    check (reassessment_status is null or reassessment_status in ('pending', 'completed')),
  drop constraint if exists attempts_reassessment_reason_length_check,
  add constraint attempts_reassessment_reason_length_check
    check (reassessment_reason is null or char_length(reassessment_reason) <= 2000),
  drop constraint if exists attempts_reassessment_completed_by_fkey,
  add constraint attempts_reassessment_completed_by_fkey
    foreign key (reassessment_completed_by) references public.profiles(user_id),
  drop constraint if exists attempts_reassessment_state_check,
  add constraint attempts_reassessment_state_check
    check (
      (
        reassessment_status is null
        and reassessment_requested_at is null
        and reassessment_completed_at is null
        and reassessment_completed_by is null
      )
      or (
        reassessment_status = 'pending'
        and reassessment_requested_at is not null
        and reassessment_completed_at is null
        and reassessment_completed_by is null
        and status = 'marked'
        and final_mark_source = 'ai'
      )
      or (
        reassessment_status = 'completed'
        and reassessment_requested_at is not null
        and reassessment_completed_at is not null
        and reassessment_completed_by is not null
        and status = 'marked'
        and final_mark_source = 'teacher'
      )
    );

create index if not exists attempts_pending_reassessment_idx
  on public.attempts (assessment_id, reassessment_requested_at)
  where reassessment_status = 'pending';

drop index if exists public.attempts_pending_marking_idx;
create index attempts_pending_marking_idx
  on public.attempts (assessment_id, submitted_at)
  where status = 'submitted';

create or replace function public.request_attempt_reassessment(
  p_attempt_public_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_student is null then
    raise exception 'Authentication is required';
  end if;
  if v_reason is not null and char_length(v_reason) > 2000 then
    raise exception 'The reassessment reason cannot exceed 2000 characters';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id
    and at.student_id = v_student
  for update;

  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'marked' or v_attempt.final_mark_source <> 'ai' then
    raise exception 'Only a final AI-marked attempt can be sent for teacher reassessment';
  end if;
  if v_attempt.reassessment_status = 'pending' then
    raise exception 'A reassessment request is already pending';
  end if;
  if v_attempt.reassessment_status = 'completed' then
    raise exception 'This attempt has already been reassessed by a teacher';
  end if;

  update public.attempts
  set reassessment_status = 'pending',
      reassessment_requested_at = now(),
      reassessment_reason = v_reason,
      reassessment_completed_at = null,
      reassessment_completed_by = null,
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student,
    'attempt_reassessment_requested',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_attempt.assessment_id,
      'currentMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'currentMarkSource', v_attempt.final_mark_source,
      'reasonProvided', v_reason is not null
    )
  );

  return jsonb_build_object(
    'status', v_attempt.reassessment_status,
    'requestedAt', v_attempt.reassessment_requested_at,
    'reason', v_attempt.reassessment_reason,
    'completedAt', v_attempt.reassessment_completed_at,
    'completedBy', v_attempt.reassessment_completed_by
  );
end;
$$;

revoke all on function public.request_attempt_reassessment(uuid, text)
  from public, anon, authenticated;
grant execute on function public.request_attempt_reassessment(uuid, text)
  to authenticated;

create or replace function public.complete_attempt_ai_marking(
  p_attempt_id bigint,
  p_student_id uuid,
  p_results jsonb,
  p_provider text,
  p_model text,
  p_prompt_fingerprint text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_usd numeric,
  p_deleted_file_ids bigint[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_answer record;
  v_result jsonb;
  v_result_count integer;
  v_awarded numeric(8,2);
  v_ai_marks numeric(8,2) := 0;
  v_auto_marks numeric(8,2) := 0;
  v_confidence numeric(5,4);
  v_review_required boolean;
  v_any_review boolean := false;
  v_summary text;
begin
  if jsonb_typeof(p_results) is distinct from 'object'
     or jsonb_typeof(p_results -> 'questions') is distinct from 'array' then
    raise exception 'The AI marking report is invalid';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.id = p_attempt_id and at.student_id = p_student_id
  for update;
  if not found or v_attempt.status <> 'marking' or v_attempt.ai_marked_at is not null then
    raise exception 'The attempt is not reserved for AI marking';
  end if;

  select count(*) into v_result_count
  from jsonb_array_elements(p_results -> 'questions');
  if v_result_count <> (
    select count(*)
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq'
  ) then
    raise exception 'The AI report does not cover every written question';
  end if;

  for v_answer in
    select aa.id as answer_id,
           aa.question_version_id,
           coalesce(aq.marks_override, qv.marks) as maximum_marks
    from public.attempt_answers aa
    join public.assessment_questions aq
      on aq.assessment_id = v_attempt.assessment_id
     and aq.question_version_id = aa.question_version_id
    join public.question_versions qv on qv.id = aa.question_version_id
    where aa.attempt_id = v_attempt.id and qv.question_type <> 'mcq'
    order by aq.position
  loop
    select item into v_result
    from jsonb_array_elements(p_results -> 'questions') as supplied(item)
    where (item ->> 'question_version_id')::bigint = v_answer.question_version_id;
    if not found then
      raise exception 'The AI report is missing a written question';
    end if;

    v_awarded := (v_result ->> 'marks_awarded')::numeric;
    v_confidence := (v_result ->> 'confidence')::numeric;
    v_review_required := coalesce((v_result ->> 'review_required')::boolean, false)
      or v_confidence < 0.7000;
    if v_awarded is null or v_awarded < 0 or v_awarded > v_answer.maximum_marks then
      raise exception 'An AI mark is outside the question maximum';
    end if;
    if v_confidence is null or v_confidence < 0 or v_confidence > 1 then
      raise exception 'An AI confidence value is invalid';
    end if;

    insert into public.ai_markings (
      attempt_answer_id, awarded_marks, feedback, confidence,
      provider, model, prompt_fingerprint, input_tokens, output_tokens, cost_usd
    ) values (
      v_answer.answer_id,
      v_awarded,
      jsonb_build_object(
        'feedback', left(coalesce(v_result ->> 'feedback', ''), 10000),
        'strengths', coalesce(v_result -> 'strengths', '[]'::jsonb),
        'improvements', coalesce(v_result -> 'improvements', '[]'::jsonb),
        'reviewRequired', v_review_required,
        'maximumMarks', v_answer.maximum_marks
      ),
      v_confidence,
      left(coalesce(p_provider, 'openai'), 100),
      left(coalesce(p_model, 'unknown'), 100),
      left(coalesce(p_prompt_fingerprint, ''), 255),
      greatest(coalesce(p_input_tokens, 0), 0),
      greatest(coalesce(p_output_tokens, 0), 0),
      greatest(coalesce(p_cost_usd, 0), 0)
    );
    v_ai_marks := v_ai_marks + v_awarded;
    v_any_review := v_any_review or v_review_required;
  end loop;

  select coalesce(sum(aa.auto_awarded_marks), 0)
  into v_auto_marks
  from public.attempt_answers aa
  join public.question_versions qv on qv.id = aa.question_version_id
  where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq';

  v_summary := left(coalesce(p_results ->> 'overall_summary', ''), 10000);
  if p_provider = 'mock' and cardinality(coalesce(p_deleted_file_ids, '{}'::bigint[])) > 0 then
    raise exception 'Mock proposals must retain all uploaded evidence';
  end if;

  update public.attempt_files af
  set processing_status = 'processed',
      processed_at = now()
  where af.attempt_id = v_attempt.id and af.deleted_at is null and p_provider <> 'mock';

  update public.attempt_files af
  set processing_status = 'deleted',
      processed_at = now(),
      deleted_at = now(),
      delete_after = now()
  where af.attempt_id = v_attempt.id
    and af.id = any(coalesce(p_deleted_file_ids, '{}'::bigint[]));

  update public.attempts
  set status = 'submitted',
      awarded_marks = null,
      final_mark_source = null,
      marked_at = null,
      marked_by = null,
      examiner_comment = null,
      ai_marked_at = now(),
      ai_report = jsonb_build_object(
        'overallSummary', v_summary,
        'strengths', coalesce(p_results -> 'overall_strengths', '[]'::jsonb),
        'improvements', coalesce(p_results -> 'overall_improvements', '[]'::jsonb),
        'reviewRequired', true,
        'provider', left(coalesce(p_provider, 'openai'), 100),
        'model', left(coalesce(p_model, 'unknown'), 100)
      ),
      reassessment_status = null,
      reassessment_requested_at = null,
      reassessment_reason = null,
      reassessment_completed_at = null,
      reassessment_completed_by = null,
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    p_student_id,
    'attempt_ai_proposed',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'status', v_attempt.status,
      'awardedMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'finalMarkSource', null,
      'internalConfidenceFlag', v_any_review,
      'provider', p_provider,
      'model', p_model,
      'deletedFileCount', cardinality(coalesce(p_deleted_file_ids, '{}'::bigint[]))
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

create or replace function public.finalize_attempt_marking(
  p_attempt_public_id uuid,
  p_question_version_ids bigint[],
  p_marks numeric[],
  p_feedback text[],
  p_examiner_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_teacher uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_written_count integer;
  v_auto_marks numeric(8,2);
  v_teacher_marks numeric(8,2) := 0;
  v_answer_id bigint;
  v_ai_marking_id bigint;
  v_max_marks numeric(8,2);
  v_is_reassessment boolean := false;
  v_previous_marks numeric(8,2);
begin
  if v_teacher is null or not (select private.is_staff()) then
    raise exception 'Active teacher access is required';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if not exists (
    select 1 from public.assessments a
    where a.id = v_attempt.assessment_id
      and (a.created_by = v_teacher or (select private.is_admin()))
  ) then
    raise exception 'Only the assessment teacher can publish this result';
  end if;

  v_is_reassessment := (
    v_attempt.status = 'marked'
    and v_attempt.final_mark_source = 'ai'
    and v_attempt.reassessment_status = 'pending'
  );
  if v_attempt.status <> 'submitted' and not v_is_reassessment then
    raise exception 'Teacher marking is available only for an unmarked submission or a student-requested reassessment';
  end if;
  if char_length(coalesce(p_examiner_comment, '')) > 10000 then
    raise exception 'Overall feedback exceeds the 10000 character limit';
  end if;

  v_previous_marks := v_attempt.awarded_marks;

  select count(*) into v_written_count
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq';

  if v_written_count = 0 then
    raise exception 'This assessment does not contain written questions';
  end if;
  if p_question_version_ids is null or p_marks is null or p_feedback is null
     or cardinality(p_question_version_ids) <> v_written_count
     or cardinality(p_marks) <> v_written_count
     or cardinality(p_feedback) <> v_written_count then
    raise exception 'Provide one mark and feedback entry for every written question';
  end if;
  if (
    select count(distinct version_id)
    from unnest(p_question_version_ids) as supplied(version_id)
  ) <> v_written_count then
    raise exception 'Written question versions must be unique';
  end if;

  insert into public.attempt_answers (attempt_id, question_id, question_version_id, locked_at)
  select v_attempt.id, aq.question_id, aq.question_version_id,
         coalesce(v_attempt.submitted_at, now())
  from public.assessment_questions aq
  where aq.assessment_id = v_attempt.assessment_id
  on conflict (attempt_id, question_version_id) do nothing;

  for v_index in 1..v_written_count loop
    if p_marks[v_index] is null or char_length(coalesce(p_feedback[v_index], '')) > 10000 then
      raise exception 'Each written question requires a valid mark and feedback of at most 10000 characters';
    end if;

    select aa.id, coalesce(aq.marks_override, qv.marks)
    into v_answer_id, v_max_marks
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    join public.attempt_answers aa
      on aa.attempt_id = v_attempt.id
     and aa.question_version_id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id
      and aq.question_version_id = p_question_version_ids[v_index]
      and qv.question_type <> 'mcq';

    if not found then
      raise exception 'A supplied question is not a written question in this assessment';
    end if;
    if p_marks[v_index] < 0 or p_marks[v_index] > v_max_marks then
      raise exception 'A written mark is outside the allowed question maximum';
    end if;

    select am.id into v_ai_marking_id
    from public.ai_markings am
    where am.attempt_answer_id = v_answer_id
    order by am.created_at desc, am.id desc
    limit 1;

    insert into public.teacher_reviews (
      attempt_answer_id, ai_marking_id, teacher_id, final_marks, feedback
    ) values (
      v_answer_id,
      v_ai_marking_id,
      v_teacher,
      p_marks[v_index],
      coalesce(btrim(p_feedback[v_index]), '')
    );
    v_teacher_marks := v_teacher_marks + p_marks[v_index];
  end loop;

  select coalesce(sum(aa.auto_awarded_marks), 0) into v_auto_marks
  from public.attempt_answers aa
  join public.question_versions qv on qv.id = aa.question_version_id
  where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq';

  update public.attempts
  set status = 'marked',
      awarded_marks = v_auto_marks + v_teacher_marks,
      final_mark_source = 'teacher',
      marked_at = now(),
      marked_by = v_teacher,
      examiner_comment = nullif(btrim(p_examiner_comment), ''),
      reassessment_status = case when v_is_reassessment then 'completed' else reassessment_status end,
      reassessment_completed_at = case when v_is_reassessment then now() else reassessment_completed_at end,
      reassessment_completed_by = case when v_is_reassessment then v_teacher else reassessment_completed_by end,
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_teacher,
    case when v_is_reassessment then 'attempt_reassessed' else 'attempt_marked' end,
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_attempt.assessment_id,
      'studentId', v_attempt.student_id,
      'markedAt', v_attempt.marked_at,
      'previousMarks', v_previous_marks,
      'awardedMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'markSource', v_attempt.final_mark_source,
      'writtenQuestionCount', v_written_count,
      'reassessment', v_is_reassessment,
      'reviewedAiReport', v_attempt.ai_marked_at is not null
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

-- Existing AI review-state attempts become final AI results under the new policy.
alter table public.attempts disable trigger attempts_prepare;
update public.attempts
set status = 'marked',
    marked_at = coalesce(marked_at, ai_marked_at, now()),
    final_mark_source = 'ai',
    marked_by = null,
    updated_at = now()
where status = 'review'
  and final_mark_source = 'ai'
  and awarded_marks is not null;
alter table public.attempts enable trigger attempts_prepare;
