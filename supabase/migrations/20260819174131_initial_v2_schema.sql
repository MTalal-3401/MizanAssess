create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null,
  role text not null default 'student' check (role in ('student', 'teacher', 'admin')),
  student_number text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_username_lower_idx on public.profiles (lower(username));
create unique index profiles_student_number_idx on public.profiles (student_number) where student_number is not null;

create table public.academic_levels (
  id bigint generated always as identity primary key,
  code text not null unique,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.subjects (
  id bigint generated always as identity primary key,
  academic_level_id bigint not null references public.academic_levels(id),
  code text not null unique,
  slug text not null unique,
  name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index subjects_academic_level_id_idx on public.subjects (academic_level_id);

create table public.chapters (
  id bigint generated always as identity primary key,
  subject_id bigint not null references public.subjects(id) on delete cascade,
  code text not null unique,
  name text not null,
  position integer not null default 0,
  active boolean not null default true,
  unique (subject_id, id)
);
create index chapters_subject_id_idx on public.chapters (subject_id);

create table public.subject_enrolments (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  subject_id bigint not null references public.subjects(id) on delete cascade,
  active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  unique (student_id, subject_id)
);
create index subject_enrolments_subject_id_idx on public.subject_enrolments (subject_id);
create index subject_enrolments_student_id_idx on public.subject_enrolments (student_id);

create table public.student_groups (
  id bigint generated always as identity primary key,
  name text not null,
  academic_level_id bigint references public.academic_levels(id),
  active boolean not null default true,
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now()
);
create index student_groups_academic_level_id_idx on public.student_groups (academic_level_id);
create index student_groups_created_by_idx on public.student_groups (created_by);

create table public.group_members (
  group_id bigint not null references public.student_groups(id) on delete cascade,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (group_id, student_id)
);
create index group_members_student_id_idx on public.group_members (student_id);

create table public.question_import_batches (
  id bigint generated always as identity primary key,
  file_name text not null,
  file_sha256 text not null,
  status text not null default 'validated' check (status in ('validated', 'imported', 'failed')),
  total_rows integer not null default 0,
  valid_rows integer not null default 0,
  invalid_rows integer not null default 0,
  error_report jsonb not null default '[]'::jsonb,
  imported_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now()
);
create index question_import_batches_imported_by_idx on public.question_import_batches (imported_by);

create table public.questions (
  id bigint generated always as identity primary key,
  external_id text not null unique,
  subject_id bigint not null references public.subjects(id),
  chapter_id bigint not null,
  import_batch_id bigint references public.question_import_batches(id),
  topic text not null,
  question_type text not null check (question_type in ('mcq', 'short', 'case_study')),
  question_text text not null,
  scenario text,
  difficulty text not null check (difficulty in ('easy', 'moderate', 'hard')),
  marks numeric(8,2) not null check (marks > 0),
  suggested_minutes integer not null check (suggested_minutes > 0 and suggested_minutes <= 240),
  source text,
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (subject_id, chapter_id) references public.chapters(subject_id, id)
);
create index questions_subject_chapter_type_idx on public.questions (subject_id, chapter_id, question_type) where status = 'active';
create index questions_subject_chapter_idx on public.questions (subject_id, chapter_id);
create index questions_import_batch_id_idx on public.questions (import_batch_id);
create index questions_created_by_idx on public.questions (created_by);

create table public.question_options (
  id bigint generated always as identity primary key,
  question_id bigint not null references public.questions(id) on delete cascade,
  option_key text not null check (option_key in ('A', 'B', 'C', 'D')),
  option_text text not null,
  unique (question_id, option_key)
);
create index question_options_question_id_idx on public.question_options (question_id);

create table public.question_requirements (
  id bigint generated always as identity primary key,
  question_id bigint not null references public.questions(id) on delete cascade,
  label text not null,
  requirement_text text not null,
  marks numeric(8,2) not null check (marks >= 0),
  position integer not null,
  unique (question_id, position)
);
create index question_requirements_question_id_idx on public.question_requirements (question_id);

create table public.examiner_profiles (
  id bigint generated always as identity primary key,
  subject_id bigint references public.subjects(id),
  question_type text not null check (question_type in ('short', 'case_study')),
  version integer not null check (version > 0),
  instructions text not null,
  output_schema jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  unique (subject_id, question_type, version)
);
create index examiner_profiles_subject_id_idx on public.examiner_profiles (subject_id);
create index examiner_profiles_created_by_idx on public.examiner_profiles (created_by);

create table public.question_solutions (
  question_id bigint primary key references public.questions(id) on delete cascade,
  correct_option text check (correct_option in ('A', 'B', 'C', 'D')),
  suggested_answer text not null,
  marking_scheme text not null,
  examiner_profile_id bigint references public.examiner_profiles(id),
  updated_at timestamptz not null default now()
);
create index question_solutions_examiner_profile_id_idx on public.question_solutions (examiner_profile_id);

create table public.assessments (
  id bigint generated always as identity primary key,
  public_id uuid not null default gen_random_uuid() unique,
  subject_id bigint not null references public.subjects(id),
  title text not null,
  instructions text,
  release_at timestamptz not null,
  deadline_at timestamptz not null,
  solution_release_at timestamptz,
  duration_minutes integer not null check (duration_minutes > 0),
  total_marks numeric(8,2) not null check (total_marks > 0),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'open', 'closed', 'archived')),
  created_by uuid not null references public.profiles(user_id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (deadline_at > release_at)
);
create index assessments_subject_id_idx on public.assessments (subject_id);
create index assessments_release_deadline_idx on public.assessments (release_at, deadline_at);
create index assessments_created_by_idx on public.assessments (created_by);

create table public.assessment_questions (
  assessment_id bigint not null references public.assessments(id) on delete cascade,
  question_id bigint not null references public.questions(id),
  position integer not null,
  marks_override numeric(8,2),
  primary key (assessment_id, question_id),
  unique (assessment_id, position)
);
create index assessment_questions_question_id_idx on public.assessment_questions (question_id);

create table public.assessment_assignments (
  assessment_id bigint not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  assigned_at timestamptz not null default now(),
  primary key (assessment_id, student_id)
);
create index assessment_assignments_student_id_idx on public.assessment_assignments (student_id);

create table public.attempts (
  id bigint generated always as identity primary key,
  public_id uuid not null default gen_random_uuid() unique,
  assessment_id bigint not null references public.assessments(id),
  student_id uuid not null references public.profiles(user_id),
  status text not null default 'in_progress' check (status in ('in_progress', 'submitted', 'marking', 'review', 'marked')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  awarded_marks numeric(8,2),
  max_marks numeric(8,2) not null,
  final_mark_source text check (final_mark_source in ('rules', 'ai', 'teacher')),
  unique (assessment_id, student_id)
);
create index attempts_student_id_idx on public.attempts (student_id);
create index attempts_assessment_id_idx on public.attempts (assessment_id);
create index attempts_status_idx on public.attempts (status);

create table public.attempt_answers (
  id bigint generated always as identity primary key,
  attempt_id bigint not null references public.attempts(id) on delete cascade,
  question_id bigint not null references public.questions(id),
  selected_option text check (selected_option in ('A', 'B', 'C', 'D')),
  text_answer text,
  locked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);
create index attempt_answers_question_id_idx on public.attempt_answers (question_id);
create index attempt_answers_attempt_id_idx on public.attempt_answers (attempt_id);

create table public.attempt_files (
  id bigint generated always as identity primary key,
  attempt_id bigint not null references public.attempts(id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  created_at timestamptz not null default now()
);
create index attempt_files_attempt_id_idx on public.attempt_files (attempt_id);

create table public.ai_markings (
  id bigint generated always as identity primary key,
  attempt_answer_id bigint not null references public.attempt_answers(id) on delete cascade,
  examiner_profile_id bigint references public.examiner_profiles(id),
  awarded_marks numeric(8,2) not null,
  feedback jsonb not null,
  confidence numeric(5,4) not null check (confidence between 0 and 1),
  provider text not null,
  model text not null,
  prompt_fingerprint text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  created_at timestamptz not null default now()
);
create index ai_markings_attempt_answer_id_idx on public.ai_markings (attempt_answer_id);
create index ai_markings_examiner_profile_id_idx on public.ai_markings (examiner_profile_id);
create index ai_markings_prompt_fingerprint_idx on public.ai_markings (prompt_fingerprint);

create table public.teacher_reviews (
  id bigint generated always as identity primary key,
  attempt_answer_id bigint not null references public.attempt_answers(id),
  ai_marking_id bigint references public.ai_markings(id),
  teacher_id uuid not null references public.profiles(user_id),
  final_marks numeric(8,2) not null,
  override_reason text,
  reviewed_at timestamptz not null default now()
);
create index teacher_reviews_attempt_answer_id_idx on public.teacher_reviews (attempt_answer_id);
create index teacher_reviews_teacher_id_idx on public.teacher_reviews (teacher_id);
create index teacher_reviews_ai_marking_id_idx on public.teacher_reviews (ai_marking_id) where ai_marking_id is not null;

create table public.performance_snapshots (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  subject_id bigint not null references public.subjects(id),
  chapter_id bigint references public.chapters(id),
  question_type text check (question_type in ('mcq', 'short', 'case_study')),
  average_percent numeric(5,2) not null,
  sample_size integer not null check (sample_size >= 0),
  source_fingerprint text not null,
  calculated_at timestamptz not null default now(),
  unique (student_id, subject_id, chapter_id, question_type, source_fingerprint)
);
create index performance_snapshots_student_subject_idx on public.performance_snapshots (student_id, subject_id, calculated_at desc);
create index performance_snapshots_subject_id_idx on public.performance_snapshots (subject_id);
create index performance_snapshots_chapter_id_idx on public.performance_snapshots (chapter_id) where chapter_id is not null;

create table public.ai_summaries (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  subject_id bigint references public.subjects(id),
  summary_kind text not null check (summary_kind in ('student_subject', 'student_overall', 'cohort')),
  content jsonb not null,
  provider text not null,
  model text,
  source_fingerprint text not null,
  created_at timestamptz not null default now(),
  unique (student_id, subject_id, summary_kind, source_fingerprint)
);
create index ai_summaries_student_id_idx on public.ai_summaries (student_id, created_at desc);
create index ai_summaries_subject_id_idx on public.ai_summaries (subject_id) where subject_id is not null;

create table private.ai_usage_ledger (
  id bigint generated always as identity primary key,
  user_id uuid references public.profiles(user_id),
  feature text not null,
  provider text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(12,6) not null default 0,
  request_fingerprint text,
  created_at timestamptz not null default now()
);
create index ai_usage_ledger_created_at_idx on private.ai_usage_ledger (created_at);
create index ai_usage_ledger_user_id_idx on private.ai_usage_ledger (user_id) where user_id is not null;

create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(user_id),
  event_type text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_events_actor_id_idx on public.audit_events (actor_id);
create index audit_events_created_at_idx on public.audit_events (created_at desc);

create trigger profiles_set_updated_at before update on public.profiles for each row execute function private.set_updated_at();
create trigger questions_set_updated_at before update on public.questions for each row execute function private.set_updated_at();
create trigger assessments_set_updated_at before update on public.assessments for each row execute function private.set_updated_at();
create trigger attempt_answers_set_updated_at before update on public.attempt_answers for each row execute function private.set_updated_at();

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_role text;
begin
  assigned_role := case
    when new.raw_app_meta_data ->> 'role' in ('student', 'teacher', 'admin') then new.raw_app_meta_data ->> 'role'
    else 'student'
  end;
  insert into public.profiles (user_id, username, display_name, role, student_number)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, new.id::text), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, new.id::text), '@', 1)),
    assigned_role,
    new.raw_app_meta_data ->> 'student_number'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

create function private.current_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select p.role from public.profiles p where p.user_id = (select auth.uid()) and p.active;
$$;

create function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_role() in ('teacher', 'admin'), false);
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.current_role() = 'admin', false);
$$;

create function private.can_access_assessment(target_assessment_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or exists (
    select 1
    from public.assessment_assignments aa
    join public.assessments a on a.id = aa.assessment_id
    where aa.assessment_id = target_assessment_id
      and aa.student_id = (select auth.uid())
      and a.release_at <= now()
  );
$$;

create function private.can_access_question(target_question_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or exists (
    select 1
    from public.assessment_questions aq
    where aq.question_id = target_question_id
      and private.can_access_assessment(aq.assessment_id)
  );
$$;

create function private.can_access_solution(target_question_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_staff() or exists (
    select 1
    from public.assessment_questions aq
    join public.assessments a on a.id = aq.assessment_id
    join public.assessment_assignments aa on aa.assessment_id = a.id
    where aq.question_id = target_question_id
      and aa.student_id = (select auth.uid())
      and a.solution_release_at is not null
      and a.solution_release_at <= now()
  );
$$;

create function private.owns_attempt(target_attempt_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attempts a
    where a.id = target_attempt_id and a.student_id = (select auth.uid())
  );
$$;

create function private.can_write_attempt(target_attempt_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attempts a
    join public.assessments assessment on assessment.id = a.assessment_id
    where a.id = target_attempt_id
      and a.student_id = (select auth.uid())
      and a.status = 'in_progress'
      and now() <= assessment.deadline_at
  );
$$;

create function private.prepare_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_marks numeric(8,2);
  privileged boolean;
begin
  privileged := coalesce((select auth.jwt() ->> 'role') = 'service_role', false) or private.is_staff();
  if tg_op = 'INSERT' then
    select a.total_marks into assessment_marks from public.assessments a where a.id = new.assessment_id;
    new.max_marks := assessment_marks;
    new.status := 'in_progress';
    new.awarded_marks := null;
    new.final_mark_source := null;
  elsif not privileged then
    new.assessment_id := old.assessment_id;
    new.student_id := old.student_id;
    new.max_marks := old.max_marks;
    new.awarded_marks := old.awarded_marks;
    new.final_mark_source := old.final_mark_source;
    if new.status not in ('in_progress', 'submitted') then
      raise exception 'Students cannot set a marking status';
    end if;
    if new.status = 'submitted' then
      new.submitted_at := coalesce(old.submitted_at, now());
    end if;
  end if;
  return new;
end;
$$;

create trigger attempts_prepare before insert or update on public.attempts
for each row execute function private.prepare_attempt();

create function private.protect_attempt_answer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (coalesce((select auth.jwt() ->> 'role') = 'service_role', false) or private.is_staff()) then
    new.attempt_id := old.attempt_id;
    new.question_id := old.question_id;
    new.locked_at := old.locked_at;
  end if;
  return new;
end;
$$;

create trigger attempt_answers_protect before update on public.attempt_answers
for each row execute function private.protect_attempt_answer();

create function private.validate_attempt_answer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.attempts a
    join public.assessment_questions aq on aq.assessment_id = a.assessment_id
    where a.id = new.attempt_id and aq.question_id = new.question_id
  ) then
    raise exception 'Question is not part of this assessment';
  end if;
  return new;
end;
$$;

create trigger attempt_answers_validate before insert or update on public.attempt_answers
for each row execute function private.validate_attempt_answer();

create function private.validate_assessment_question()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.assessments a
    join public.questions q on q.id = new.question_id
    where a.id = new.assessment_id and a.subject_id = q.subject_id
  ) then
    raise exception 'Question subject must match assessment subject';
  end if;
  return new;
end;
$$;

create trigger assessment_questions_validate before insert or update on public.assessment_questions
for each row execute function private.validate_assessment_question();

revoke all on all functions in schema private from public, anon, authenticated;

create function public.record_ai_usage(
  p_user_id uuid,
  p_feature text,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_usd numeric,
  p_request_fingerprint text
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_id bigint;
begin
  insert into private.ai_usage_ledger (user_id, feature, provider, model, input_tokens, output_tokens, cost_usd, request_fingerprint)
  values (p_user_id, p_feature, p_provider, p_model, greatest(p_input_tokens, 0), greatest(p_output_tokens, 0), greatest(p_cost_usd, 0), p_request_fingerprint)
  returning id into inserted_id;
  return inserted_id;
end;
$$;

create function public.ai_spend_today()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.cost_usd), 0) from private.ai_usage_ledger l where l.created_at >= current_date;
$$;

revoke all on function public.record_ai_usage(uuid, text, text, text, integer, integer, numeric, text) from public, anon, authenticated;
revoke all on function public.ai_spend_today() from public, anon, authenticated;
grant execute on function public.record_ai_usage(uuid, text, text, text, integer, integer, numeric, text) to service_role;
grant execute on function public.ai_spend_today() to service_role;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant usage on schema public to authenticated;
grant usage on schema private to authenticated;
grant execute on function private.current_role() to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_access_assessment(bigint) to authenticated;
grant execute on function private.can_access_question(bigint) to authenticated;
grant execute on function private.can_access_solution(bigint) to authenticated;
grant execute on function private.owns_attempt(bigint) to authenticated;
grant execute on function private.can_write_attempt(bigint) to authenticated;

grant select on public.academic_levels, public.subjects, public.chapters to authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant select, insert, update, delete on public.subject_enrolments, public.student_groups, public.group_members to authenticated;
grant select, insert, update, delete on public.question_import_batches, public.questions, public.question_options, public.question_requirements, public.question_solutions, public.examiner_profiles to authenticated;
grant select, insert, update, delete on public.assessments, public.assessment_questions, public.assessment_assignments to authenticated;
grant select, insert, update on public.attempts, public.attempt_answers, public.attempt_files to authenticated;
grant select, insert, update on public.ai_markings, public.teacher_reviews, public.performance_snapshots, public.ai_summaries to authenticated;
grant select on public.audit_events to authenticated;
grant usage, select on all sequences in schema public to authenticated;

alter table public.profiles enable row level security;
alter table public.academic_levels enable row level security;
alter table public.subjects enable row level security;
alter table public.chapters enable row level security;
alter table public.subject_enrolments enable row level security;
alter table public.student_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.question_import_batches enable row level security;
alter table public.questions enable row level security;
alter table public.question_options enable row level security;
alter table public.question_requirements enable row level security;
alter table public.question_solutions enable row level security;
alter table public.examiner_profiles enable row level security;
alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.assessment_assignments enable row level security;
alter table public.attempts enable row level security;
alter table public.attempt_answers enable row level security;
alter table public.attempt_files enable row level security;
alter table public.ai_markings enable row level security;
alter table public.teacher_reviews enable row level security;
alter table public.performance_snapshots enable row level security;
alter table public.ai_summaries enable row level security;
alter table public.audit_events enable row level security;

create policy "authenticated read levels" on public.academic_levels for select to authenticated using (true);
create policy "authenticated read subjects" on public.subjects for select to authenticated using (true);
create policy "authenticated read chapters" on public.chapters for select to authenticated using (true);

create policy "read own or staff profiles" on public.profiles for select to authenticated using (user_id = (select auth.uid()) or (select private.is_staff()));
create policy "update own profile" on public.profiles for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "read own or staff enrolments" on public.subject_enrolments for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff manage enrolments" on public.subject_enrolments for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read relevant groups" on public.student_groups for select to authenticated using ((select private.is_staff()) or exists (select 1 from public.group_members gm where gm.group_id = id and gm.student_id = (select auth.uid())));
create policy "staff manage groups" on public.student_groups for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff group members" on public.group_members for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff manage group members" on public.group_members for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

create policy "staff manage import batches" on public.question_import_batches for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read released or staff questions" on public.questions for select to authenticated using (private.can_access_question(id));
create policy "staff manage questions" on public.questions for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read released or staff options" on public.question_options for select to authenticated using (private.can_access_question(question_id));
create policy "staff manage options" on public.question_options for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read released or staff requirements" on public.question_requirements for select to authenticated using (private.can_access_question(question_id));
create policy "staff manage requirements" on public.question_requirements for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read released solutions or staff" on public.question_solutions for select to authenticated using (private.can_access_solution(question_id));
create policy "staff manage solutions" on public.question_solutions for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff manage examiner profiles" on public.examiner_profiles for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

create policy "read assigned or staff assessments" on public.assessments for select to authenticated using (private.can_access_assessment(id));
create policy "staff manage assessments" on public.assessments for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read assigned or staff assessment questions" on public.assessment_questions for select to authenticated using (private.can_access_assessment(assessment_id));
create policy "staff manage assessment questions" on public.assessment_questions for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff assignments" on public.assessment_assignments for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff manage assignments" on public.assessment_assignments for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

create policy "read own or staff attempts" on public.attempts for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "students create assigned attempts" on public.attempts for insert to authenticated with check (student_id = (select auth.uid()) and private.can_access_assessment(assessment_id));
create policy "students update own in-progress attempts" on public.attempts for update to authenticated using (student_id = (select auth.uid()) and status = 'in_progress') with check (student_id = (select auth.uid()));
create policy "staff manage attempts" on public.attempts for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff answers" on public.attempt_answers for select to authenticated using (private.owns_attempt(attempt_id) or (select private.is_staff()));
create policy "students create unlocked answers" on public.attempt_answers for insert to authenticated with check (private.can_write_attempt(attempt_id));
create policy "students update unlocked answers" on public.attempt_answers for update to authenticated using (private.can_write_attempt(attempt_id) and locked_at is null) with check (private.can_write_attempt(attempt_id));
create policy "staff manage answers" on public.attempt_answers for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff files" on public.attempt_files for select to authenticated using (private.owns_attempt(attempt_id) or (select private.is_staff()));
create policy "students add files to unlocked attempts" on public.attempt_files for insert to authenticated with check (private.can_write_attempt(attempt_id));
create policy "staff manage files" on public.attempt_files for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

create policy "read own or staff markings" on public.ai_markings for select to authenticated using ((select private.is_staff()) or exists (select 1 from public.attempt_answers aa join public.attempts a on a.id = aa.attempt_id where aa.id = attempt_answer_id and a.student_id = (select auth.uid()) and a.status = 'marked'));
create policy "staff manage markings" on public.ai_markings for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff reviews" on public.teacher_reviews for select to authenticated using ((select private.is_staff()) or exists (select 1 from public.attempt_answers aa join public.attempts a on a.id = aa.attempt_id where aa.id = attempt_answer_id and a.student_id = (select auth.uid()) and a.status = 'marked'));
create policy "staff manage reviews" on public.teacher_reviews for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff snapshots" on public.performance_snapshots for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff manage snapshots" on public.performance_snapshots for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "read own or staff summaries" on public.ai_summaries for select to authenticated using (student_id = (select auth.uid()) or (select private.is_staff()));
create policy "staff manage summaries" on public.ai_summaries for all to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff read audit events" on public.audit_events for select to authenticated using ((select private.is_staff()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('attempt-files', 'attempt-files', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "students read own attempt files" on storage.objects for select to authenticated
using (bucket_id = 'attempt-files' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_staff())));
create policy "students upload own attempt files" on storage.objects for insert to authenticated
with check (bucket_id = 'attempt-files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "staff delete attempt files" on storage.objects for delete to authenticated
using (bucket_id = 'attempt-files' and (select private.is_staff()));

create function public.import_question_batch(p_file_name text, p_file_sha256 text, p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  batch_id bigint;
  row_data jsonb;
  subject_id_value bigint;
  chapter_id_value bigint;
  question_id_value bigint;
  inserted_count integer := 0;
  option_data record;
  requirement_data jsonb;
begin
  if not private.is_staff() then
    raise exception 'Teacher access is required';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 500 then
    raise exception 'Question rows must be an array of no more than 500 items';
  end if;

  insert into public.question_import_batches (file_name, file_sha256, status, total_rows, valid_rows, imported_by)
  values (p_file_name, p_file_sha256, 'validated', jsonb_array_length(p_rows), jsonb_array_length(p_rows), (select auth.uid()))
  returning id into batch_id;

  for row_data in select value from jsonb_array_elements(p_rows)
  loop
    select s.id, c.id into subject_id_value, chapter_id_value
    from public.subjects s
    join public.chapters c on c.subject_id = s.id
    where upper(s.code) = upper(row_data ->> 'subjectCode')
      and upper(c.code) = upper(row_data ->> 'chapterCode')
      and s.active and c.active;
    if subject_id_value is null or chapter_id_value is null then
      raise exception 'Invalid subject and chapter combination for %', row_data ->> 'externalId';
    end if;

    insert into public.questions (
      external_id, subject_id, chapter_id, import_batch_id, topic, question_type,
      question_text, scenario, difficulty, marks, suggested_minutes, source, status, created_by
    ) values (
      row_data ->> 'externalId', subject_id_value, chapter_id_value, batch_id,
      row_data ->> 'topic', row_data ->> 'type', row_data ->> 'question',
      nullif(row_data ->> 'scenario', ''), row_data ->> 'difficulty',
      (row_data ->> 'marks')::numeric, (row_data ->> 'suggestedMinutes')::integer,
      nullif(row_data ->> 'source', ''), row_data ->> 'status', (select auth.uid())
    ) returning id into question_id_value;

    if row_data ->> 'type' = 'mcq' then
      for option_data in
        select value, ordinality from jsonb_array_elements_text(row_data -> 'options') with ordinality
      loop
        insert into public.question_options (question_id, option_key, option_text)
        values (question_id_value, chr(64 + option_data.ordinality::integer), option_data.value);
      end loop;
    end if;

    for requirement_data in select value from jsonb_array_elements(coalesce(row_data -> 'requirements', '[]'::jsonb))
    loop
      insert into public.question_requirements (question_id, label, requirement_text, marks, position)
      values (
        question_id_value,
        requirement_data ->> 'label',
        requirement_data ->> 'text',
        (requirement_data ->> 'marks')::numeric,
        (requirement_data ->> 'position')::integer
      );
    end loop;

    insert into public.question_solutions (question_id, correct_option, suggested_answer, marking_scheme)
    values (
      question_id_value,
      case when row_data ->> 'type' = 'mcq' then chr(65 + (row_data ->> 'correctOption')::integer) else null end,
      row_data ->> 'suggestedAnswer',
      row_data ->> 'markingGuidance'
    );
    inserted_count := inserted_count + 1;
  end loop;

  update public.question_import_batches set status = 'imported' where id = batch_id;
  return jsonb_build_object('batchId', batch_id, 'insertedCount', inserted_count);
end;
$$;

revoke all on function public.import_question_batch(text, text, jsonb) from public, anon;
grant execute on function public.import_question_batch(text, text, jsonb) to authenticated;

create function public.reserve_ai_budget(
  p_user_id uuid,
  p_feature text,
  p_provider text,
  p_model text,
  p_request_fingerprint text,
  p_estimated_cost_usd numeric,
  p_daily_budget_usd numeric
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_spend numeric;
  reservation_id bigint;
begin
  if p_estimated_cost_usd is null or p_estimated_cost_usd <= 0 or p_daily_budget_usd is null or p_daily_budget_usd <= 0 then
    raise exception 'Positive estimated cost and budget are required';
  end if;
  perform pg_advisory_xact_lock(hashtext('mizanassess-ai-daily-budget'));
  select coalesce(sum(cost_usd), 0) into current_spend
  from private.ai_usage_ledger where created_at >= current_date;
  if current_spend + p_estimated_cost_usd > p_daily_budget_usd then
    raise exception 'Daily AI budget reached';
  end if;
  insert into private.ai_usage_ledger (user_id, feature, provider, model, cost_usd, request_fingerprint)
  values (p_user_id, p_feature, p_provider, p_model, p_estimated_cost_usd, p_request_fingerprint)
  returning id into reservation_id;
  return reservation_id;
end;
$$;

create function public.finalize_ai_usage(p_reservation_id bigint, p_input_tokens integer, p_output_tokens integer, p_actual_cost_usd numeric)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.ai_usage_ledger
  set input_tokens = greatest(p_input_tokens, 0),
      output_tokens = greatest(p_output_tokens, 0),
      cost_usd = case when p_actual_cost_usd is null or p_actual_cost_usd <= 0 then cost_usd else greatest(p_actual_cost_usd, cost_usd) end
  where id = p_reservation_id;
$$;

revoke all on function public.reserve_ai_budget(uuid, text, text, text, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.finalize_ai_usage(bigint, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.reserve_ai_budget(uuid, text, text, text, text, numeric, numeric) to service_role;
grant execute on function public.finalize_ai_usage(bigint, integer, integer, numeric) to service_role;

