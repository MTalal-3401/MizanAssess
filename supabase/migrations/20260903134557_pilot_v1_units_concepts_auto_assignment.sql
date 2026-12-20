-- Pilot v1: Units terminology compatibility, concept-aware question bank, backend auto-assignment,
-- immutable concept classification, and reassessment workflow retirement.

create unique index if not exists concepts_chapter_name_uidx
  on public.concepts (chapter_id, name);

alter table public.concepts enable row level security;

drop policy if exists concepts_active_read on public.concepts;
create policy concepts_active_read
  on public.concepts for select
  to authenticated
  using (active = true or (select private.is_staff()));

drop policy if exists concepts_staff_insert on public.concepts;
create policy concepts_staff_insert
  on public.concepts for insert
  to authenticated
  with check ((select private.is_staff()));

drop policy if exists concepts_staff_update on public.concepts;
create policy concepts_staff_update
  on public.concepts for update
  to authenticated
  using ((select private.is_staff()))
  with check ((select private.is_staff()));

drop policy if exists concepts_staff_delete on public.concepts;
create policy concepts_staff_delete
  on public.concepts for delete
  to authenticated
  using ((select private.is_staff()));

grant select, insert, update, delete on public.concepts to authenticated;
grant usage, select on sequence public.concepts_id_seq to authenticated;

create or replace function public.import_question_batch(
  p_file_name text,
  p_file_sha256 text,
  p_rows jsonb
)
returns jsonb
language plpgsql
set search_path to ''
as $function$
declare
  batch_id bigint;
  row_data jsonb;
  subject_id_value bigint;
  chapter_id_value bigint;
  concept_id_value bigint;
  concept_name_value text;
  question_id_value bigint;
  existing_question_id bigint;
  inserted_count integer := 0;
  updated_count integer := 0;
  option_data record;
  requirement_data jsonb;
  correct_option_index integer;
  active_value boolean;
begin
  if (select auth.uid()) is null or not (select private.is_staff()) then
    raise exception 'Teacher access is required';
  end if;

  if jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0
     or jsonb_array_length(p_rows) > 500 then
    raise exception 'Question rows must be a non-empty array of no more than 500 items';
  end if;

  if nullif(btrim(p_file_name), '') is null
     or nullif(btrim(p_file_sha256), '') is null then
    raise exception 'The import file name and SHA-256 are required';
  end if;

  insert into public.question_import_batches (
    file_name, file_sha256, status, total_rows, valid_rows, invalid_rows, imported_by
  ) values (
    btrim(p_file_name), lower(btrim(p_file_sha256)), 'validated',
    jsonb_array_length(p_rows), jsonb_array_length(p_rows), 0, (select auth.uid())
  ) returning id into batch_id;

  for row_data in select value from jsonb_array_elements(p_rows)
  loop
    subject_id_value := null;
    chapter_id_value := null;
    concept_id_value := null;
    existing_question_id := null;

    if nullif(btrim(row_data ->> 'externalId'), '') is null then
      raise exception 'Every question requires an External Question ID';
    end if;

    select s.id, c.id
      into subject_id_value, chapter_id_value
    from public.subjects s
    join public.chapters c on c.subject_id = s.id
    where upper(s.code) = upper(btrim(row_data ->> 'subjectCode'))
      and upper(c.code) = upper(btrim(coalesce(row_data ->> 'unitCode', row_data ->> 'chapterCode')))
      and s.active and c.active;

    if subject_id_value is null or chapter_id_value is null then
      raise exception 'Invalid or archived subject and unit combination for %', row_data ->> 'externalId';
    end if;

    concept_name_value := nullif(btrim(row_data ->> 'concept'), '');
    if concept_name_value is null then
      raise exception 'Every question requires a Concept for %', row_data ->> 'externalId';
    end if;

    select c.id into concept_id_value
    from public.concepts c
    where c.chapter_id = chapter_id_value
      and lower(c.name) = lower(concept_name_value)
    limit 1;

    if concept_id_value is null then
      insert into public.concepts (chapter_id, name, description, learning_objective, active)
      values (chapter_id_value, concept_name_value, null, null, true)
      returning id into concept_id_value;
    else
      update public.concepts
      set active = true, updated_at = now()
      where id = concept_id_value;
    end if;

    if coalesce(row_data ->> 'type', '') not in ('mcq', 'short', 'case_study') then
      raise exception 'Invalid question type for %', row_data ->> 'externalId';
    end if;

    active_value := case
      when not (row_data ? 'active') then true
      when lower(btrim(coalesce(row_data ->> 'active', ''))) in ('false','no','n','0') then false
      else true
    end;

    if row_data ->> 'type' = 'mcq' then
      if jsonb_typeof(row_data -> 'options') <> 'array'
         or jsonb_array_length(row_data -> 'options') < 2
         or jsonb_array_length(row_data -> 'options') > 4 then
        raise exception 'MCQ % must contain between two and four options', row_data ->> 'externalId';
      end if;
      correct_option_index := (row_data ->> 'correctOption')::integer;
      if correct_option_index < 0 or correct_option_index >= jsonb_array_length(row_data -> 'options') then
        raise exception 'MCQ % must identify one valid correct option', row_data ->> 'externalId';
      end if;
    else
      correct_option_index := null;
    end if;

    if row_data ? 'requirements' and jsonb_typeof(row_data -> 'requirements') <> 'array' then
      raise exception 'Requirements must be an array for %', row_data ->> 'externalId';
    end if;

    select q.id into existing_question_id
    from public.questions q
    where q.external_id = upper(btrim(row_data ->> 'externalId'));

    insert into public.questions (
      external_id, subject_id, chapter_id, concept_id, import_batch_id, topic,
      question_type, question_text, scenario, difficulty, marks, suggested_minutes,
      source, status, active, created_by
    ) values (
      upper(btrim(row_data ->> 'externalId')),
      subject_id_value,
      chapter_id_value,
      concept_id_value,
      batch_id,
      coalesce(nullif(btrim(row_data ->> 'topic'), ''), upper(btrim(row_data ->> 'externalId'))),
      row_data ->> 'type',
      btrim(row_data ->> 'question'),
      nullif(btrim(row_data ->> 'scenario'), ''),
      row_data ->> 'difficulty',
      (row_data ->> 'marks')::numeric,
      (row_data ->> 'suggestedMinutes')::integer,
      nullif(btrim(row_data ->> 'source'), ''),
      case when active_value then 'active' else 'archived' end,
      active_value,
      (select auth.uid())
    )
    on conflict (external_id) do update set
      subject_id = excluded.subject_id,
      chapter_id = excluded.chapter_id,
      concept_id = excluded.concept_id,
      import_batch_id = excluded.import_batch_id,
      topic = excluded.topic,
      question_type = excluded.question_type,
      question_text = excluded.question_text,
      scenario = excluded.scenario,
      difficulty = excluded.difficulty,
      marks = excluded.marks,
      suggested_minutes = excluded.suggested_minutes,
      source = excluded.source,
      status = excluded.status,
      active = excluded.active,
      updated_at = now()
    returning id into question_id_value;

    delete from public.question_options where question_id = question_id_value;
    delete from public.question_requirements where question_id = question_id_value;
    delete from public.question_solutions where question_id = question_id_value;

    if row_data ->> 'type' = 'mcq' then
      for option_data in
        select value, ordinality
        from jsonb_array_elements_text(row_data -> 'options') with ordinality
      loop
        insert into public.question_options (question_id, option_key, option_text)
        values (question_id_value, chr(64 + option_data.ordinality::integer), btrim(option_data.value));
      end loop;
    end if;

    for requirement_data in
      select value from jsonb_array_elements(coalesce(row_data -> 'requirements', '[]'::jsonb))
    loop
      insert into public.question_requirements (question_id, label, requirement_text, marks, position)
      values (
        question_id_value,
        btrim(requirement_data ->> 'label'),
        btrim(requirement_data ->> 'text'),
        (requirement_data ->> 'marks')::numeric,
        (requirement_data ->> 'position')::integer
      );
    end loop;

    insert into public.question_solutions (question_id, correct_option, suggested_answer, marking_scheme)
    values (
      question_id_value,
      case when correct_option_index is not null then chr(65 + correct_option_index) else null end,
      coalesce(nullif(btrim(row_data ->> 'suggestedAnswer'), ''), 'No suggested answer supplied.'),
      coalesce(nullif(btrim(coalesce(row_data ->> 'markingGuidance', row_data ->> 'markingScheme')), ''), 'Apply professional judgement consistently.')
    );

    if existing_question_id is null then inserted_count := inserted_count + 1;
    else updated_count := updated_count + 1;
    end if;
  end loop;

  update public.question_import_batches set status = 'imported' where id = batch_id;

  return jsonb_build_object(
    'batchId', batch_id,
    'insertedCount', inserted_count,
    'updatedCount', updated_count,
    'processedCount', inserted_count + updated_count
  );
end;
$function$;

create or replace function public.save_assessment(
  p_assessment_public_id uuid,
  p_subject_id bigint,
  p_title text,
  p_instructions text,
  p_announcement_at timestamptz,
  p_release_at timestamptz,
  p_deadline_at timestamptz,
  p_solution_release_at timestamptz,
  p_duration_minutes integer,
  p_status text,
  p_question_ids bigint[],
  p_student_ids uuid[]
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_assessment_id bigint;
  v_assessment_public_id uuid;
  v_question_id bigint;
  v_position integer;
  v_question public.questions%rowtype;
  v_version_id bigint;
  v_version_number integer;
  v_content_hash text;
  v_total_marks numeric(8,2);
  v_created boolean := false;
  v_existing public.assessments%rowtype;
  v_student_count integer := 0;
begin
  if v_actor is null or not (select private.is_staff()) then
    raise exception 'Only an active teacher can save assessments';
  end if;
  if not exists (select 1 from public.subjects s where s.id = p_subject_id and s.active) then
    raise exception 'Select an active subject';
  end if;
  if nullif(btrim(p_title), '') is null or char_length(btrim(p_title)) > 200 then
    raise exception 'Assessment title is required and must not exceed 200 characters';
  end if;
  if p_status not in ('draft', 'published', 'archived') then raise exception 'Invalid assessment status'; end if;
  if p_announcement_at is null or p_release_at is null or p_deadline_at is null
     or p_announcement_at > p_release_at or p_release_at >= p_deadline_at then
    raise exception 'Announcement, release, and deadline times are invalid';
  end if;
  if p_solution_release_at is not null and p_solution_release_at < p_deadline_at then
    raise exception 'Solutions cannot be released before the assessment deadline';
  end if;
  if p_duration_minutes is null or p_duration_minutes < 1 or p_duration_minutes > 480 then
    raise exception 'Duration must be between 1 and 480 minutes';
  end if;
  if coalesce(cardinality(p_question_ids), 0) = 0 then raise exception 'Select at least one question'; end if;
  if (select count(*) <> count(distinct item) from unnest(p_question_ids) item) then
    raise exception 'A question can appear only once in an assessment';
  end if;

  select count(*) into v_student_count
  from public.subject_enrolments se
  join public.profiles p on p.user_id = se.student_id
  where se.subject_id = p_subject_id and se.active and p.role = 'student' and p.active;

  if p_status = 'published' and v_student_count = 0 then
    raise exception 'A published assessment requires at least one active student enrolled in the selected subject';
  end if;

  if p_assessment_public_id is null then
    insert into public.assessments (
      subject_id, title, instructions, announcement_at, release_at, deadline_at,
      solution_release_at, duration_minutes, total_marks, status, created_by
    ) values (
      p_subject_id, btrim(p_title), nullif(btrim(p_instructions), ''),
      p_announcement_at, p_release_at, p_deadline_at, p_solution_release_at,
      p_duration_minutes, 1, p_status, v_actor
    ) returning id, public_id into v_assessment_id, v_assessment_public_id;
    v_created := true;
  else
    select * into v_existing from public.assessments a
    where a.public_id = p_assessment_public_id for update;
    if not found then raise exception 'Assessment not found'; end if;
    if exists (select 1 from public.attempts at where at.assessment_id = v_existing.id) then
      raise exception 'An assessment with attempts can no longer be edited';
    end if;
    if v_existing.status = 'published' and v_existing.release_at <= now() then
      raise exception 'A released assessment can no longer be edited';
    end if;
    v_assessment_id := v_existing.id;
    v_assessment_public_id := v_existing.public_id;
    update public.assessments set
      subject_id = p_subject_id,
      title = btrim(p_title),
      instructions = nullif(btrim(p_instructions), ''),
      announcement_at = p_announcement_at,
      release_at = p_release_at,
      deadline_at = p_deadline_at,
      solution_release_at = p_solution_release_at,
      duration_minutes = p_duration_minutes,
      status = p_status,
      updated_at = now()
    where id = v_assessment_id;
    delete from public.assessment_questions where assessment_id = v_assessment_id;
    delete from public.assessment_assignments where assessment_id = v_assessment_id;
  end if;

  for v_question_id, v_position in
    select item, ordinality::integer from unnest(p_question_ids) with ordinality selected(item, ordinality)
  loop
    select q.* into v_question
    from public.questions q
    join public.chapters c on c.id = q.chapter_id and c.subject_id = q.subject_id
    join public.concepts cp on cp.id = q.concept_id and cp.chapter_id = q.chapter_id
    where q.id = v_question_id
      and q.subject_id = p_subject_id
      and q.status = 'active'
      and q.active
      and c.active
      and cp.active
    for update of q;
    if not found then
      raise exception 'Question % is not active or does not have an active concept in the selected subject', v_question_id;
    end if;
    if not exists (select 1 from public.question_solutions qs where qs.question_id = v_question_id) then
      raise exception 'Question % does not have a complete solution record', v_question.external_id;
    end if;

    select md5(jsonb_build_object(
      'externalId', v_question.external_id,
      'subjectId', v_question.subject_id,
      'chapterId', v_question.chapter_id,
      'conceptId', v_question.concept_id,
      'topic', v_question.topic,
      'questionType', v_question.question_type,
      'questionText', v_question.question_text,
      'scenario', v_question.scenario,
      'difficulty', v_question.difficulty,
      'marks', v_question.marks,
      'suggestedMinutes', v_question.suggested_minutes,
      'source', v_question.source,
      'options', coalesce((select jsonb_agg(jsonb_build_object('key', qo.option_key, 'text', qo.option_text) order by qo.option_key) from public.question_options qo where qo.question_id = v_question_id), '[]'::jsonb),
      'requirements', coalesce((select jsonb_agg(jsonb_build_object('label', qr.label, 'text', qr.requirement_text, 'marks', qr.marks, 'position', qr.position) order by qr.position) from public.question_requirements qr where qr.question_id = v_question_id), '[]'::jsonb),
      'solution', (select jsonb_build_object('correctOption', qs.correct_option, 'suggestedAnswer', qs.suggested_answer, 'markingScheme', qs.marking_scheme, 'examinerProfileId', qs.examiner_profile_id) from public.question_solutions qs where qs.question_id = v_question_id)
    )::text) into v_content_hash;

    select qv.id into v_version_id from public.question_versions qv
    where qv.question_id = v_question_id and qv.content_hash = v_content_hash;

    if not found then
      select coalesce(max(qv.version_number), 0) + 1 into v_version_number
      from public.question_versions qv where qv.question_id = v_question_id;

      insert into public.question_versions (
        question_id, version_number, content_hash, external_id, subject_id,
        chapter_id, concept_id, topic, question_type, question_text, scenario,
        difficulty, marks, suggested_minutes, source, created_by
      ) values (
        v_question.id, v_version_number, v_content_hash, v_question.external_id,
        v_question.subject_id, v_question.chapter_id, v_question.concept_id,
        v_question.topic, v_question.question_type, v_question.question_text,
        v_question.scenario, v_question.difficulty, v_question.marks,
        v_question.suggested_minutes, v_question.source, v_actor
      ) returning id into v_version_id;

      insert into public.question_version_options (question_version_id, option_key, option_text)
      select v_version_id, qo.option_key, qo.option_text from public.question_options qo where qo.question_id = v_question_id;

      insert into public.question_version_requirements (question_version_id, label, requirement_text, marks, position)
      select v_version_id, qr.label, qr.requirement_text, qr.marks, qr.position from public.question_requirements qr where qr.question_id = v_question_id;

      insert into public.question_version_solutions (question_version_id, correct_option, suggested_answer, marking_scheme, examiner_profile_id)
      select v_version_id, qs.correct_option, qs.suggested_answer, qs.marking_scheme, qs.examiner_profile_id
      from public.question_solutions qs where qs.question_id = v_question_id;
    end if;

    insert into public.assessment_questions (assessment_id, question_id, question_version_id, position)
    values (v_assessment_id, v_question_id, v_version_id, v_position);
  end loop;

  select sum(coalesce(aq.marks_override, qv.marks)) into v_total_marks
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_assessment_id;

  update public.assessments set total_marks = v_total_marks, updated_at = now()
  where id = v_assessment_id;

  -- Authoritative assignment is derived on the server. p_student_ids is retained only
  -- for backwards compatibility with older frontend builds and is intentionally ignored.
  insert into public.assessment_assignments (assessment_id, student_id)
  select v_assessment_id, se.student_id
  from public.subject_enrolments se
  join public.profiles p on p.user_id = se.student_id
  where se.subject_id = p_subject_id
    and se.active
    and p.role = 'student'
    and p.active
  on conflict (assessment_id, student_id) do nothing;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_actor,
    case when v_created then 'assessment_created' else 'assessment_updated' end,
    'assessment',
    v_assessment_public_id::text,
    jsonb_build_object(
      'subjectId', p_subject_id,
      'status', p_status,
      'questionCount', cardinality(p_question_ids),
      'studentCount', v_student_count,
      'assignmentMode', 'automatic_subject_enrolment',
      'totalMarks', v_total_marks
    )
  );

  return jsonb_build_object(
    'id', v_assessment_id,
    'publicId', v_assessment_public_id,
    'status', p_status,
    'totalMarks', v_total_marks,
    'assignedStudentCount', v_student_count,
    'assignmentMode', 'automatic_subject_enrolment'
  );
end;
$function$;

-- Reassessment is retired from the pilot workflow. Keep historical columns/functions for
-- compatibility/audit purposes, but make the student-facing RPC unreachable.
revoke execute on function public.request_attempt_reassessment(uuid, text) from anon, authenticated, public;
