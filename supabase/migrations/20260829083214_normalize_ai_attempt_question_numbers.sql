create or replace function private.normalize_assessment_question_text(
  p_assessment_id bigint,
  p_value text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result text := coalesce(p_value, '');
  v_row record;
begin
  if p_value is null then
    return null;
  end if;

  for v_row in
    select aq.question_version_id, aq.position
    from public.assessment_questions aq
    where aq.assessment_id = p_assessment_id
      and aq.question_version_id <> aq.position
    order by length(aq.question_version_id::text) desc, aq.question_version_id desc
  loop
    v_result := regexp_replace(v_result, format(E'\\m[Qq]%s\\M', v_row.question_version_id), format('__MAMQ_%s__', v_row.position), 'g');
    v_result := regexp_replace(v_result, format(E'(?i)\\mQuestion[[:space:]]+%s\\M', v_row.question_version_id), format('__MAMQUESTION_%s__', v_row.position), 'g');
  end loop;

  for v_row in
    select distinct aq.position
    from public.assessment_questions aq
    where aq.assessment_id = p_assessment_id
    order by aq.position
  loop
    v_result := replace(v_result, format('__MAMQ_%s__', v_row.position), format('Q%s', v_row.position));
    v_result := replace(v_result, format('__MAMQUESTION_%s__', v_row.position), format('Question %s', v_row.position));
  end loop;

  return v_result;
end;
$$;

create or replace function private.normalize_assessment_question_json(
  p_assessment_id bigint,
  p_value jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_value is null then
    return null;
  end if;
  return private.normalize_assessment_question_text(p_assessment_id, p_value::text)::jsonb;
end;
$$;

revoke all on function private.normalize_assessment_question_text(bigint, text) from public, anon, authenticated;
revoke all on function private.normalize_assessment_question_json(bigint, jsonb) from public, anon, authenticated;
grant execute on function private.normalize_assessment_question_text(bigint, text) to service_role;
grant execute on function private.normalize_assessment_question_json(bigint, jsonb) to service_role;

create or replace function private.normalize_attempt_ai_display_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ai_report is not null and (tg_op = 'INSERT' or new.ai_report is distinct from old.ai_report) then
    new.ai_report := private.normalize_assessment_question_json(new.assessment_id, new.ai_report);
  end if;
  if new.examiner_comment is not null and (tg_op = 'INSERT' or new.examiner_comment is distinct from old.examiner_comment) then
    new.examiner_comment := private.normalize_assessment_question_text(new.assessment_id, new.examiner_comment);
  end if;
  return new;
end;
$$;

revoke all on function private.normalize_attempt_ai_display_trigger() from public, anon, authenticated;

drop trigger if exists normalize_attempt_ai_display on public.attempts;
create trigger normalize_attempt_ai_display
before insert or update of ai_report, examiner_comment
on public.attempts
for each row execute function private.normalize_attempt_ai_display_trigger();

create or replace function private.normalize_ai_marking_feedback_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_assessment_id bigint;
begin
  if new.feedback is null then
    return new;
  end if;

  select at.assessment_id
    into v_assessment_id
  from public.attempt_answers aa
  join public.attempts at on at.id = aa.attempt_id
  where aa.id = new.attempt_answer_id;

  if v_assessment_id is not null then
    new.feedback := private.normalize_assessment_question_json(v_assessment_id, new.feedback);
  end if;
  return new;
end;
$$;

revoke all on function private.normalize_ai_marking_feedback_trigger() from public, anon, authenticated;

drop trigger if exists normalize_ai_marking_feedback on public.ai_markings;
create trigger normalize_ai_marking_feedback
before insert or update of feedback
on public.ai_markings
for each row execute function private.normalize_ai_marking_feedback_trigger();

create or replace function public.claim_attempt_ai_marking(p_attempt_public_id uuid, p_student_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
begin
  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id and at.student_id = p_student_id
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;

  if v_attempt.status = 'marking' and v_attempt.updated_at < now() - interval '10 minutes' then
    update public.attempts set status = 'submitted', updated_at = now()
    where id = v_attempt.id;
    v_attempt.status := 'submitted';
  end if;
  if v_attempt.status = 'marking' then
    raise exception 'AI marking is already in progress';
  end if;
  if v_attempt.status <> 'submitted' or v_attempt.ai_marked_at is not null then
    raise exception 'Only an unproposed submitted written attempt can be marked by AI';
  end if;
  if not exists (
    select 1
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq'
  ) then
    raise exception 'This assessment does not contain written questions';
  end if;

  update public.attempts set status = 'marking', updated_at = now() where id = v_attempt.id;

  return jsonb_build_object(
    'attemptId', v_attempt.id,
    'attemptPublicId', v_attempt.public_id,
    'studentId', v_attempt.student_id,
    'assessmentId', v_attempt.assessment_id,
    'maxMarks', v_attempt.max_marks,
    'automaticMarks', coalesce((
      select sum(aa.auto_awarded_marks)
      from public.attempt_answers aa
      join public.question_versions qv on qv.id = aa.question_version_id
      where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq'
    ), 0),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'answerId', aa.id,
          'questionVersionId', qv.id,
          'displayQuestionNumber', aq.position,
          'questionType', qv.question_type,
          'questionText', format(
            'PUBLIC ASSESSMENT LABEL: Q%s. In all feedback and summaries, refer to this question only as Q%s; never use the internal question-version ID as a question number.%s%s',
            aq.position, aq.position, E'\n\n', qv.question_text
          ),
          'scenario', qv.scenario,
          'marks', coalesce(aq.marks_override, qv.marks),
          'typedAnswer', coalesce(aa.text_answer, ''),
          'requirements', coalesce((
            select jsonb_agg(jsonb_build_object(
              'label', qvr.label,
              'text', qvr.requirement_text,
              'marks', qvr.marks,
              'position', qvr.position
            ) order by qvr.position)
            from public.question_version_requirements qvr
            where qvr.question_version_id = qv.id
          ), '[]'::jsonb),
          'solution', (
            select jsonb_build_object('suggestedAnswer', qvs.suggested_answer, 'markingScheme', qvs.marking_scheme)
            from public.question_version_solutions qvs
            where qvs.question_version_id = qv.id
          ),
          'files', coalesce((
            select jsonb_agg(jsonb_build_object(
              'id', af.id,
              'storagePath', af.storage_path,
              'originalName', af.original_name,
              'contentType', af.content_type,
              'sizeBytes', af.size_bytes
            ) order by af.created_at, af.id)
            from public.attempt_files af
            where af.attempt_id = v_attempt.id
              and af.question_version_id = qv.id
              and af.deleted_at is null
          ), '[]'::jsonb)
        ) order by aq.position
      )
      from public.assessment_questions aq
      join public.question_versions qv on qv.id = aq.question_version_id
      join public.attempt_answers aa on aa.attempt_id = v_attempt.id and aa.question_version_id = qv.id
      where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq'
    ), '[]'::jsonb)
  );
end;
$$;
