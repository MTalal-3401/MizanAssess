-- V5 teacher marking and result publication
-- Adds an atomic manual marking workflow for submitted written assessments.

alter table public.attempts
  add column marked_at timestamptz,
  add column marked_by uuid,
  add column examiner_comment text;

alter table public.attempts
  add constraint attempts_marked_by_fkey
    foreign key (marked_by) references public.profiles(user_id),
  add constraint attempts_examiner_comment_length_check
    check (examiner_comment is null or char_length(examiner_comment) <= 10000);

update public.attempts
set marked_at = coalesce(submitted_at, updated_at, now())
where status = 'marked' and marked_at is null;

alter table public.attempts
  add constraint attempts_marked_state_check
    check (
      status <> 'marked'
      or (
        marked_at is not null
        and awarded_marks is not null
        and final_mark_source is not null
        and (final_mark_source <> 'teacher' or marked_by is not null)
      )
    );

create index attempts_marked_by_idx on public.attempts (marked_by)
  where marked_by is not null;
create index attempts_pending_marking_idx
  on public.attempts (assessment_id, submitted_at)
  where status = 'submitted';

alter table public.teacher_reviews
  add column feedback text not null default '';
alter table public.teacher_reviews
  add constraint teacher_reviews_attempt_answer_key unique (attempt_answer_id),
  add constraint teacher_reviews_final_marks_nonnegative_check check (final_marks >= 0),
  add constraint teacher_reviews_feedback_length_check check (char_length(feedback) <= 10000);

create or replace function private.prepare_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_marks numeric(8,2);
  privileged boolean;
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
    new.marked_at := null;
    new.marked_by := null;
    new.examiner_comment := null;
    new.updated_at := now();
  elsif not privileged then
    new.assessment_id := old.assessment_id;
    new.student_id := old.student_id;
    new.started_at := old.started_at;
    new.due_at := old.due_at;
    new.max_marks := old.max_marks;
    if new.status not in ('in_progress', 'submitted', 'marked') then
      raise exception 'Students cannot set a marking status';
    end if;
    if new.status = 'in_progress' then
      new.awarded_marks := null;
      new.final_mark_source := null;
      new.submitted_at := old.submitted_at;
      new.marked_at := null;
      new.marked_by := null;
      new.examiner_comment := null;
    elsif new.status = 'submitted' then
      new.awarded_marks := null;
      new.final_mark_source := null;
      new.submitted_at := coalesce(old.submitted_at, now());
      new.marked_at := null;
      new.marked_by := null;
      new.examiner_comment := null;
    elsif new.status = 'marked' then
      if new.awarded_marks is null or new.final_mark_source is distinct from 'rules' then
        raise exception 'A rules-marked attempt requires a valid mark';
      end if;
      new.submitted_at := coalesce(old.submitted_at, now());
      new.marked_at := coalesce(old.marked_at, now());
      new.marked_by := null;
      new.examiner_comment := 'Multiple-choice answers were marked automatically.';
    end if;
    new.updated_at := now();
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.build_attempt_payload(target_attempt_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', at.id,
      'publicId', at.public_id,
      'status', at.status,
      'startedAt', at.started_at,
      'dueAt', at.due_at,
      'submittedAt', at.submitted_at,
      'markedAt', at.marked_at,
      'markedBy', at.marked_by,
      'examinerComment', at.examiner_comment,
      'awardedMarks', at.awarded_marks,
      'maxMarks', at.max_marks,
      'finalMarkSource', at.final_mark_source
    ),
    'assessment', jsonb_build_object(
      'id', a.id,
      'publicId', a.public_id,
      'subjectId', a.subject_id,
      'title', a.title,
      'instructions', a.instructions,
      'releaseAt', a.release_at,
      'deadlineAt', a.deadline_at,
      'solutionReleaseAt', a.solution_release_at,
      'durationMinutes', a.duration_minutes,
      'totalMarks', a.total_marks,
      'status', a.status
    ),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'versionId', qv.id,
          'questionId', qv.question_id,
          'externalId', qv.external_id,
          'chapterId', qv.chapter_id,
          'topic', qv.topic,
          'questionType', qv.question_type,
          'questionText', qv.question_text,
          'scenario', qv.scenario,
          'difficulty', qv.difficulty,
          'marks', coalesce(aq.marks_override, qv.marks),
          'suggestedMinutes', qv.suggested_minutes,
          'position', aq.position,
          'options', coalesce((
            select jsonb_agg(
              jsonb_build_object('key', qvo.option_key, 'text', qvo.option_text)
              order by qvo.option_key
            )
            from public.question_version_options qvo
            where qvo.question_version_id = qv.id
          ), '[]'::jsonb),
          'requirements', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'label', qvr.label,
                'text', qvr.requirement_text,
                'marks', qvr.marks,
                'position', qvr.position
              )
              order by qvr.position
            )
            from public.question_version_requirements qvr
            where qvr.question_version_id = qv.id
          ), '[]'::jsonb),
          'solution', case
            when (select private.is_staff()) or (
              at.student_id = (select auth.uid())
              and at.status = 'marked'
              and a.solution_release_at is not null
              and a.solution_release_at <= now()
            ) then (
              select jsonb_build_object(
                'correctOption', qvs.correct_option,
                'suggestedAnswer', qvs.suggested_answer,
                'markingScheme', qvs.marking_scheme
              )
              from public.question_version_solutions qvs
              where qvs.question_version_id = qv.id
            )
            else null
          end
        )
        order by aq.position
      )
      from public.assessment_questions aq
      join public.question_versions qv on qv.id = aq.question_version_id
      where aq.assessment_id = a.id
    ), '[]'::jsonb),
    'answers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'questionVersionId', aa.question_version_id,
          'selectedOption', aa.selected_option,
          'textAnswer', aa.text_answer,
          'autoAwardedMarks', case
            when (select private.is_staff()) or at.status = 'marked'
              then aa.auto_awarded_marks
            else null
          end,
          'teacherAwardedMarks', case
            when (select private.is_staff()) or at.status = 'marked'
              then tr.final_marks
            else null
          end,
          'teacherFeedback', case
            when (select private.is_staff()) or at.status = 'marked'
              then tr.feedback
            else null
          end,
          'lockedAt', aa.locked_at,
          'updatedAt', aa.updated_at
        )
        order by aa.id
      )
      from public.attempt_answers aa
      left join public.teacher_reviews tr on tr.attempt_answer_id = aa.id
      where aa.attempt_id = at.id
    ), '[]'::jsonb)
  )
  from public.attempts at
  join public.assessments a on a.id = at.assessment_id
  where at.id = target_attempt_id;
$$;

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
      'status', v_attempt.status,
      'autoMarks', case when v_written_count = 0 then v_auto_marks else null end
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
  v_max_marks numeric(8,2);
  v_index integer;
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
    select 1
    from public.assessments a
    where a.id = v_attempt.assessment_id
      and (a.created_by = v_teacher or (select private.is_admin()))
  ) then
    raise exception 'Only the assessment teacher can publish this result';
  end if;
  if v_attempt.status <> 'submitted' then
    raise exception 'Only a submitted written attempt can be marked';
  end if;
  if char_length(coalesce(p_examiner_comment, '')) > 10000 then
    raise exception 'Overall feedback exceeds the 10000 character limit';
  end if;

  select count(*)
  into v_written_count
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_attempt.assessment_id
    and qv.question_type <> 'mcq';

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

  insert into public.attempt_answers (
    attempt_id, question_id, question_version_id, locked_at
  )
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

    insert into public.teacher_reviews (
      attempt_answer_id, teacher_id, final_marks, feedback
    ) values (
      v_answer_id,
      v_teacher,
      p_marks[v_index],
      coalesce(btrim(p_feedback[v_index]), '')
    );
    v_teacher_marks := v_teacher_marks + p_marks[v_index];
  end loop;

  select coalesce(sum(aa.auto_awarded_marks), 0)
  into v_auto_marks
  from public.attempt_answers aa
  join public.question_versions qv on qv.id = aa.question_version_id
  where aa.attempt_id = v_attempt.id
    and qv.question_type = 'mcq';

  update public.attempts
  set status = 'marked',
      awarded_marks = v_auto_marks + v_teacher_marks,
      final_mark_source = 'teacher',
      marked_at = now(),
      marked_by = v_teacher,
      examiner_comment = nullif(btrim(p_examiner_comment), ''),
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_teacher,
    'attempt_marked',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_attempt.assessment_id,
      'studentId', v_attempt.student_id,
      'markedAt', v_attempt.marked_at,
      'awardedMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'markSource', v_attempt.final_mark_source,
      'writtenQuestionCount', v_written_count
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

revoke insert, update, delete on table public.teacher_reviews from authenticated;
grant select on table public.teacher_reviews to authenticated;
drop policy "staff create reviews" on public.teacher_reviews;
drop policy "staff update reviews" on public.teacher_reviews;

revoke all on function public.finalize_attempt_marking(
  uuid, bigint[], numeric[], text[], text
) from public, anon, authenticated;
grant execute on function public.finalize_attempt_marking(
  uuid, bigint[], numeric[], text[], text
) to authenticated;

notify pgrst, 'reload schema';
