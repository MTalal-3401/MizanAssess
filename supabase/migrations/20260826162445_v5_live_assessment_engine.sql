-- V5 live assessment engine
-- Makes assessment creation, immutable question snapshots, attempts, autosave,
-- and final submission authoritative in Supabase.

do $$
begin
  if exists (select 1 from public.assessments)
     or exists (select 1 from public.attempts)
     or exists (select 1 from public.attempt_answers) then
    raise exception 'Assessment migration requires the pre-launch assessment tables to be empty';
  end if;
end;
$$;

create table public.question_versions (
  id bigint generated always as identity primary key,
  question_id bigint not null references public.questions(id),
  version_number integer not null check (version_number > 0),
  content_hash text not null,
  external_id text not null,
  subject_id bigint not null references public.subjects(id),
  chapter_id bigint not null,
  topic text not null,
  question_type text not null check (question_type in ('mcq', 'short', 'case_study')),
  question_text text not null,
  scenario text,
  difficulty text not null check (difficulty in ('easy', 'moderate', 'hard')),
  marks numeric(8,2) not null check (marks > 0),
  suggested_minutes integer not null check (suggested_minutes > 0 and suggested_minutes <= 240),
  source text,
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  unique (question_id, version_number),
  unique (question_id, content_hash),
  foreign key (subject_id, chapter_id) references public.chapters(subject_id, id)
);

create index question_versions_subject_chapter_idx
  on public.question_versions (subject_id, chapter_id);
create index question_versions_question_id_idx
  on public.question_versions (question_id);

create table public.question_version_options (
  question_version_id bigint not null references public.question_versions(id) on delete cascade,
  option_key text not null check (option_key in ('A', 'B', 'C', 'D')),
  option_text text not null,
  primary key (question_version_id, option_key)
);

create table public.question_version_requirements (
  question_version_id bigint not null references public.question_versions(id) on delete cascade,
  label text not null,
  requirement_text text not null,
  marks numeric(8,2) not null check (marks >= 0),
  position integer not null check (position > 0),
  primary key (question_version_id, position)
);

create table public.question_version_solutions (
  question_version_id bigint primary key references public.question_versions(id) on delete cascade,
  correct_option text check (correct_option in ('A', 'B', 'C', 'D')),
  suggested_answer text not null,
  marking_scheme text not null,
  examiner_profile_id bigint references public.examiner_profiles(id),
  created_at timestamptz not null default now()
);

alter table public.assessments
  add column announcement_at timestamptz;
update public.assessments set announcement_at = release_at where announcement_at is null;
alter table public.assessments alter column announcement_at set not null;
alter table public.assessments drop constraint assessments_status_check;
alter table public.assessments
  add constraint assessments_status_check check (status in ('draft', 'published', 'archived')),
  add constraint assessments_announcement_timeline_check
    check (announcement_at <= release_at and release_at < deadline_at),
  add constraint assessments_solution_timeline_check
    check (solution_release_at is null or solution_release_at >= deadline_at);
create index assessments_status_announcement_idx
  on public.assessments (status, announcement_at);

alter table public.assessment_questions
  add column question_version_id bigint;
alter table public.assessment_questions
  add constraint assessment_questions_question_version_id_fkey
    foreign key (question_version_id) references public.question_versions(id);
alter table public.assessment_questions alter column question_version_id set not null;
alter table public.assessment_questions
  add constraint assessment_questions_assessment_version_key
    unique (assessment_id, question_version_id);
create index assessment_questions_question_version_id_idx
  on public.assessment_questions (question_version_id);

alter table public.attempts
  add column due_at timestamptz,
  add column updated_at timestamptz not null default now();
alter table public.attempts alter column due_at set not null;
alter table public.attempts
  add constraint attempts_due_after_start_check check (due_at > started_at),
  add constraint attempts_awarded_marks_check
    check (awarded_marks is null or (awarded_marks >= 0 and awarded_marks <= max_marks));
create index attempts_student_status_idx
  on public.attempts (student_id, status, started_at desc);

alter table public.attempt_answers
  add column question_version_id bigint,
  add column auto_awarded_marks numeric(8,2);
alter table public.attempt_answers
  add constraint attempt_answers_question_version_id_fkey
    foreign key (question_version_id) references public.question_versions(id),
  add constraint attempt_answers_auto_marks_check
    check (auto_awarded_marks is null or auto_awarded_marks >= 0);
alter table public.attempt_answers alter column question_version_id set not null;
alter table public.attempt_answers
  drop constraint attempt_answers_attempt_id_question_id_key;
alter table public.attempt_answers
  add constraint attempt_answers_attempt_version_key
    unique (attempt_id, question_version_id);
create index attempt_answers_question_version_id_idx
  on public.attempt_answers (question_version_id);

create or replace function private.student_is_assessment_ready(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.student_profile_details d on d.user_id = p.user_id
    where p.user_id = target_student_id
      and p.role = 'student'
      and p.active
      and d.profile_completed_at is not null
  );
$$;

create or replace function private.can_access_assessment(target_assessment_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_staff()) or exists (
    select 1
    from public.assessment_assignments aa
    join public.assessments a on a.id = aa.assessment_id
    where aa.assessment_id = target_assessment_id
      and aa.student_id = (select auth.uid())
      and a.status = 'published'
      and a.announcement_at <= now()
      and private.student_is_assessment_ready(aa.student_id)
  );
$$;

create or replace function private.can_access_question(target_question_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_staff());
$$;

create or replace function private.can_access_solution(target_question_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_staff());
$$;

create or replace function private.can_write_attempt(target_attempt_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.attempts a
    where a.id = target_attempt_id
      and a.student_id = (select auth.uid())
      and a.status = 'in_progress'
      and now() <= a.due_at
      and private.student_is_assessment_ready(a.student_id)
  );
$$;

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
    if new.status = 'submitted' then
      new.awarded_marks := null;
      new.final_mark_source := null;
      new.submitted_at := coalesce(old.submitted_at, now());
    elsif new.status = 'marked' then
      if new.awarded_marks is null or new.final_mark_source is distinct from 'rules' then
        raise exception 'A rules-marked attempt requires a valid mark';
      end if;
      new.submitted_at := coalesce(old.submitted_at, now());
    end if;
    new.updated_at := now();
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.protect_attempt_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (
    coalesce((select auth.jwt() ->> 'role') = 'service_role', false)
    or (select private.is_staff())
  ) then
    new.attempt_id := old.attempt_id;
    new.question_id := old.question_id;
    new.question_version_id := old.question_version_id;
    if old.locked_at is not null then
      new.selected_option := old.selected_option;
      new.text_answer := old.text_answer;
      new.auto_awarded_marks := old.auto_awarded_marks;
      new.locked_at := old.locked_at;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.validate_attempt_answer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.attempts a
    join public.assessment_questions aq on aq.assessment_id = a.assessment_id
    where a.id = new.attempt_id
      and aq.question_id = new.question_id
      and aq.question_version_id = new.question_version_id
  ) then
    raise exception 'Question version is not part of this assessment';
  end if;
  return new;
end;
$$;

create or replace function private.validate_assessment_question()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.assessments a
    join public.question_versions qv on qv.id = new.question_version_id
    where a.id = new.assessment_id
      and a.subject_id = qv.subject_id
      and qv.question_id = new.question_id
  ) then
    raise exception 'Question version must match the assessment subject and question';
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
          ), '[]'::jsonb)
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
          'autoAwardedMarks', aa.auto_awarded_marks,
          'lockedAt', aa.locked_at,
          'updatedAt', aa.updated_at
        )
        order by aa.id
      )
      from public.attempt_answers aa
      where aa.attempt_id = at.id
    ), '[]'::jsonb)
  )
  from public.attempts at
  join public.assessments a on a.id = at.assessment_id
  where at.id = target_attempt_id;
$$;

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
set search_path = ''
as $$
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
  if p_status not in ('draft', 'published', 'archived') then
    raise exception 'Invalid assessment status';
  end if;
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
  if coalesce(cardinality(p_question_ids), 0) = 0 then
    raise exception 'Select at least one question';
  end if;
  if (select count(*) <> count(distinct item) from unnest(p_question_ids) item) then
    raise exception 'A question can appear only once in an assessment';
  end if;
  if p_status = 'published' and coalesce(cardinality(p_student_ids), 0) = 0 then
    raise exception 'A published assessment must be assigned to at least one enrolled student';
  end if;
  if exists (
    select 1
    from unnest(coalesce(p_student_ids, array[]::uuid[])) sid
    left join public.profiles p on p.user_id = sid
    left join public.subject_enrolments se
      on se.student_id = sid and se.subject_id = p_subject_id and se.active
    where p.user_id is null
       or p.role <> 'student'
       or not p.active
       or se.id is null
  ) then
    raise exception 'Assessments can only be assigned to active students enrolled in the selected subject';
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
    select * into v_existing
    from public.assessments a
    where a.public_id = p_assessment_public_id
    for update;
    if not found then
      raise exception 'Assessment not found';
    end if;
    if exists (select 1 from public.attempts at where at.assessment_id = v_existing.id) then
      raise exception 'An assessment with attempts can no longer be edited';
    end if;
    if v_existing.status = 'published' and v_existing.release_at <= now() then
      raise exception 'A released assessment can no longer be edited';
    end if;
    v_assessment_id := v_existing.id;
    v_assessment_public_id := v_existing.public_id;
    update public.assessments
    set subject_id = p_subject_id,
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
    select item, ordinality::integer
    from unnest(p_question_ids) with ordinality selected(item, ordinality)
  loop
    select q.* into v_question
    from public.questions q
    join public.chapters c on c.id = q.chapter_id and c.subject_id = q.subject_id
    where q.id = v_question_id
      and q.subject_id = p_subject_id
      and q.status = 'active'
      and c.active
    for update of q;
    if not found then
      raise exception 'Question % is not active in the selected subject', v_question_id;
    end if;
    if not exists (select 1 from public.question_solutions qs where qs.question_id = v_question_id) then
      raise exception 'Question % does not have a complete solution record', v_question.external_id;
    end if;

    select md5(jsonb_build_object(
      'externalId', v_question.external_id,
      'subjectId', v_question.subject_id,
      'chapterId', v_question.chapter_id,
      'topic', v_question.topic,
      'questionType', v_question.question_type,
      'questionText', v_question.question_text,
      'scenario', v_question.scenario,
      'difficulty', v_question.difficulty,
      'marks', v_question.marks,
      'suggestedMinutes', v_question.suggested_minutes,
      'source', v_question.source,
      'options', coalesce((
        select jsonb_agg(jsonb_build_object('key', qo.option_key, 'text', qo.option_text) order by qo.option_key)
        from public.question_options qo where qo.question_id = v_question_id
      ), '[]'::jsonb),
      'requirements', coalesce((
        select jsonb_agg(jsonb_build_object(
          'label', qr.label, 'text', qr.requirement_text,
          'marks', qr.marks, 'position', qr.position
        ) order by qr.position)
        from public.question_requirements qr where qr.question_id = v_question_id
      ), '[]'::jsonb),
      'solution', (
        select jsonb_build_object(
          'correctOption', qs.correct_option,
          'suggestedAnswer', qs.suggested_answer,
          'markingScheme', qs.marking_scheme,
          'examinerProfileId', qs.examiner_profile_id
        )
        from public.question_solutions qs where qs.question_id = v_question_id
      )
    )::text) into v_content_hash;

    select qv.id into v_version_id
    from public.question_versions qv
    where qv.question_id = v_question_id and qv.content_hash = v_content_hash;

    if not found then
      select coalesce(max(qv.version_number), 0) + 1 into v_version_number
      from public.question_versions qv
      where qv.question_id = v_question_id;

      insert into public.question_versions (
        question_id, version_number, content_hash, external_id, subject_id,
        chapter_id, topic, question_type, question_text, scenario, difficulty,
        marks, suggested_minutes, source, created_by
      ) values (
        v_question.id, v_version_number, v_content_hash, v_question.external_id,
        v_question.subject_id, v_question.chapter_id, v_question.topic,
        v_question.question_type, v_question.question_text, v_question.scenario,
        v_question.difficulty, v_question.marks, v_question.suggested_minutes,
        v_question.source, v_actor
      ) returning id into v_version_id;

      insert into public.question_version_options (question_version_id, option_key, option_text)
      select v_version_id, qo.option_key, qo.option_text
      from public.question_options qo
      where qo.question_id = v_question_id;

      insert into public.question_version_requirements (
        question_version_id, label, requirement_text, marks, position
      )
      select v_version_id, qr.label, qr.requirement_text, qr.marks, qr.position
      from public.question_requirements qr
      where qr.question_id = v_question_id;

      insert into public.question_version_solutions (
        question_version_id, correct_option, suggested_answer,
        marking_scheme, examiner_profile_id
      )
      select v_version_id, qs.correct_option, qs.suggested_answer,
             qs.marking_scheme, qs.examiner_profile_id
      from public.question_solutions qs
      where qs.question_id = v_question_id;
    end if;

    insert into public.assessment_questions (
      assessment_id, question_id, question_version_id, position
    ) values (
      v_assessment_id, v_question_id, v_version_id, v_position
    );
  end loop;

  select sum(coalesce(aq.marks_override, qv.marks)) into v_total_marks
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_assessment_id;

  update public.assessments
  set total_marks = v_total_marks, updated_at = now()
  where id = v_assessment_id;

  insert into public.assessment_assignments (assessment_id, student_id)
  select v_assessment_id, sid
  from (
    select distinct sid
    from unnest(coalesce(p_student_ids, array[]::uuid[])) sid
  ) selected_students;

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
      'studentCount', coalesce(cardinality(p_student_ids), 0),
      'totalMarks', v_total_marks
    )
  );

  return jsonb_build_object(
    'id', v_assessment_id,
    'publicId', v_assessment_public_id,
    'status', p_status,
    'totalMarks', v_total_marks
  );
end;
$$;

create or replace function public.start_assessment_attempt(p_assessment_public_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_assessment public.assessments%rowtype;
  v_attempt public.attempts%rowtype;
  v_now timestamptz := now();
begin
  if v_student is null or not private.student_is_assessment_ready(v_student) then
    raise exception 'Complete your active student profile before starting an assessment';
  end if;

  select a.* into v_assessment
  from public.assessments a
  where a.public_id = p_assessment_public_id
  for update;
  if not found then
    raise exception 'Assessment not found';
  end if;
  if v_assessment.status <> 'published'
     or v_assessment.release_at > v_now
     or v_assessment.deadline_at <= v_now then
    raise exception 'This assessment is not currently open';
  end if;
  if not exists (
    select 1 from public.assessment_assignments aa
    where aa.assessment_id = v_assessment.id and aa.student_id = v_student
  ) then
    raise exception 'This assessment is not assigned to your account';
  end if;
  if not exists (
    select 1 from public.subject_enrolments se
    where se.student_id = v_student
      and se.subject_id = v_assessment.subject_id
      and se.active
  ) then
    raise exception 'Your subject enrolment is not active';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.assessment_id = v_assessment.id and at.student_id = v_student
  for update;

  if found then
    if v_attempt.status <> 'in_progress' then
      raise exception 'This assessment has already been submitted';
    end if;
    if v_attempt.due_at <= v_now then
      raise exception 'The time allowed for this attempt has expired';
    end if;
    return private.build_attempt_payload(v_attempt.id);
  end if;

  insert into public.attempts (
    assessment_id, student_id, started_at, due_at, max_marks
  ) values (
    v_assessment.id,
    v_student,
    v_now,
    least(v_now + make_interval(mins => v_assessment.duration_minutes), v_assessment.deadline_at),
    v_assessment.total_marks
  ) returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student,
    'attempt_started',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_assessment.public_id,
      'startedAt', v_attempt.started_at,
      'dueAt', v_attempt.due_at
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

create or replace function public.save_attempt_answer(
  p_attempt_public_id uuid,
  p_question_version_id bigint,
  p_selected_option text,
  p_text_answer text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_question_id bigint;
  v_question_type text;
  v_selected_option text := nullif(upper(btrim(p_selected_option)), '');
  v_text_answer text := p_text_answer;
  v_answer public.attempt_answers%rowtype;
begin
  if v_student is null or not private.student_is_assessment_ready(v_student) then
    raise exception 'Active student access is required';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id and at.student_id = v_student
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'in_progress' or now() > v_attempt.due_at then
    raise exception 'This attempt is locked';
  end if;

  select aq.question_id, qv.question_type
  into v_question_id, v_question_type
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_attempt.assessment_id
    and aq.question_version_id = p_question_version_id;
  if not found then
    raise exception 'Question version is not part of this attempt';
  end if;

  if v_question_type = 'mcq' then
    if v_selected_option is null or not exists (
      select 1 from public.question_version_options qvo
      where qvo.question_version_id = p_question_version_id
        and qvo.option_key = v_selected_option
    ) then
      raise exception 'Select a valid answer option';
    end if;
    v_text_answer := null;
  else
    v_selected_option := null;
    if char_length(coalesce(v_text_answer, '')) > 100000 then
      raise exception 'Typed answer exceeds the 100000 character limit';
    end if;
  end if;

  insert into public.attempt_answers (
    attempt_id, question_id, question_version_id, selected_option, text_answer
  ) values (
    v_attempt.id, v_question_id, p_question_version_id,
    v_selected_option, v_text_answer
  )
  on conflict (attempt_id, question_version_id) do update
  set selected_option = excluded.selected_option,
      text_answer = excluded.text_answer,
      updated_at = now()
  returning * into v_answer;

  return jsonb_build_object(
    'questionVersionId', v_answer.question_version_id,
    'savedAt', v_answer.updated_at
  );
end;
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

create or replace function public.get_assessment_attempt(p_attempt_public_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
begin
  if v_actor is null then
    raise exception 'Authentication is required';
  end if;
  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.student_id <> v_actor and not (select private.is_staff()) then
    raise exception 'You do not have access to this attempt';
  end if;
  return private.build_attempt_payload(v_attempt.id);
end;
$$;

revoke all on table public.question_versions from anon, authenticated;
revoke all on table public.question_version_options from anon, authenticated;
revoke all on table public.question_version_requirements from anon, authenticated;
revoke all on table public.question_version_solutions from anon, authenticated;
grant select on table public.question_versions to authenticated;
grant select on table public.question_version_options to authenticated;
grant select on table public.question_version_requirements to authenticated;
grant select on table public.question_version_solutions to authenticated;

revoke insert, update, delete on table public.assessments from authenticated;
revoke insert, update, delete on table public.assessment_questions from authenticated;
revoke insert, update, delete on table public.assessment_assignments from authenticated;
revoke insert, update, delete on table public.attempts from authenticated;
revoke insert, update, delete on table public.attempt_answers from authenticated;
grant select on table public.assessments to authenticated;
grant select on table public.assessment_questions to authenticated;
grant select on table public.assessment_assignments to authenticated;
grant select on table public.attempts to authenticated;
grant select on table public.attempt_answers to authenticated;

alter table public.question_versions enable row level security;
alter table public.question_version_options enable row level security;
alter table public.question_version_requirements enable row level security;
alter table public.question_version_solutions enable row level security;

create policy "staff read question versions"
  on public.question_versions for select to authenticated
  using ((select private.is_staff()));
create policy "staff read question version options"
  on public.question_version_options for select to authenticated
  using ((select private.is_staff()));
create policy "staff read question version requirements"
  on public.question_version_requirements for select to authenticated
  using ((select private.is_staff()));
create policy "staff read question version solutions"
  on public.question_version_solutions for select to authenticated
  using ((select private.is_staff()));

drop policy "read assigned or staff assessments" on public.assessments;
create policy "read announced assigned or staff assessments"
  on public.assessments for select to authenticated
  using (private.can_access_assessment(id));

drop policy "read assigned or staff assessment questions" on public.assessment_questions;
create policy "staff read assessment questions"
  on public.assessment_questions for select to authenticated
  using ((select private.is_staff()));

drop policy "staff create assessments" on public.assessments;
drop policy "staff update assessments" on public.assessments;
drop policy "staff delete assessments" on public.assessments;
drop policy "staff create assessment questions" on public.assessment_questions;
drop policy "staff update assessment questions" on public.assessment_questions;
drop policy "staff delete assessment questions" on public.assessment_questions;
drop policy "staff create assignments" on public.assessment_assignments;
drop policy "staff update assignments" on public.assessment_assignments;
drop policy "staff delete assignments" on public.assessment_assignments;
drop policy "create assigned or staff attempts" on public.attempts;
drop policy "update own or staff attempts" on public.attempts;
drop policy "create unlocked or staff answers" on public.attempt_answers;
drop policy "update unlocked or staff answers" on public.attempt_answers;

revoke all on function private.student_is_assessment_ready(uuid) from public, anon, authenticated;
revoke all on function private.build_attempt_payload(bigint) from public, anon, authenticated;
grant execute on function private.can_access_assessment(bigint) to authenticated;

revoke all on function public.save_assessment(
  uuid, bigint, text, text, timestamptz, timestamptz, timestamptz,
  timestamptz, integer, text, bigint[], uuid[]
) from public, anon, authenticated;
revoke all on function public.start_assessment_attempt(uuid) from public, anon, authenticated;
revoke all on function public.save_attempt_answer(uuid, bigint, text, text) from public, anon, authenticated;
revoke all on function public.submit_attempt(uuid) from public, anon, authenticated;
revoke all on function public.get_assessment_attempt(uuid) from public, anon, authenticated;

grant execute on function public.save_assessment(
  uuid, bigint, text, text, timestamptz, timestamptz, timestamptz,
  timestamptz, integer, text, bigint[], uuid[]
) to authenticated;
grant execute on function public.start_assessment_attempt(uuid) to authenticated;
grant execute on function public.save_attempt_answer(uuid, bigint, text, text) to authenticated;
grant execute on function public.submit_attempt(uuid) to authenticated;
grant execute on function public.get_assessment_attempt(uuid) to authenticated;

notify pgrst, 'reload schema';
