-- MizanAssess: dynamic assessment eligibility by active subject enrolment.
-- Students who enrol after an assessment was created/published must still receive
-- access to any assessment for that subject that is currently available.

create or replace function private.sync_assessment_assignments_for_enrolment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.active then
    insert into public.assessment_assignments (assessment_id, student_id)
    select a.id, new.student_id
    from public.assessments a
    where a.subject_id = new.subject_id
    on conflict (assessment_id, student_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists subject_enrolments_sync_assessment_assignments on public.subject_enrolments;
create trigger subject_enrolments_sync_assessment_assignments
after insert or update of active, subject_id on public.subject_enrolments
for each row
execute function private.sync_assessment_assignments_for_enrolment();

insert into public.assessment_assignments (assessment_id, student_id)
select a.id, se.student_id
from public.assessments a
join public.subject_enrolments se on se.subject_id = a.subject_id and se.active
join public.profiles p on p.user_id = se.student_id
where p.role = 'student'
  and p.active
on conflict (assessment_id, student_id) do nothing;

create or replace function private.can_access_assessment(target_assessment_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.is_staff()) or exists (
    select 1
    from public.assessments a
    join public.subject_enrolments se
      on se.subject_id = a.subject_id
     and se.student_id = (select auth.uid())
     and se.active
    where a.id = target_assessment_id
      and a.status = 'published'
      and a.announcement_at <= now()
      and private.student_is_assessment_ready(se.student_id)
  );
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
    select 1
    from public.subject_enrolments se
    where se.student_id = v_student
      and se.subject_id = v_assessment.subject_id
      and se.active
  ) then
    raise exception 'Your subject enrolment is not active';
  end if;

  insert into public.assessment_assignments (assessment_id, student_id)
  values (v_assessment.id, v_student)
  on conflict (assessment_id, student_id) do nothing;

  select at.* into v_attempt
  from public.attempts at
  where at.assessment_id = v_assessment.id
    and at.student_id = v_student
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
      'dueAt', v_attempt.due_at,
      'eligibilitySource', 'active_subject_enrolment'
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;