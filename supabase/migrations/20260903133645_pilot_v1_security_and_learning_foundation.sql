alter table private.ai_usage_ledger enable row level security;
alter table private.ai_summary_refresh_queue enable row level security;

revoke all on table private.ai_usage_ledger from anon, authenticated;
revoke all on table private.ai_summary_refresh_queue from anon, authenticated;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='concepts' and column_name='updated_at'
  ) then
    alter table public.concepts add column updated_at timestamptz not null default now();
  end if;
end $$;

create table if not exists public.assessment_ai_summary (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  assessment_id bigint not null references public.assessments(id) on delete cascade,
  unit_analysis jsonb not null default '{}'::jsonb,
  concept_analysis jsonb not null default '{}'::jsonb,
  strengths jsonb not null default '[]'::jsonb,
  weaknesses jsonb not null default '[]'::jsonb,
  recommendations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (student_id, assessment_id)
);

alter table public.assessment_ai_summary enable row level security;
revoke all on table public.assessment_ai_summary from anon;
grant select on table public.assessment_ai_summary to authenticated;
grant select, insert, update, delete on table public.assessment_ai_summary to service_role;

create policy assessment_ai_summary_student_select
on public.assessment_ai_summary
for select
to authenticated
using ((select auth.uid()) = student_id or (select private.is_staff()));

create table if not exists public.student_learning_profiles (
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  subject_id bigint not null references public.subjects(id) on delete cascade,
  unit_scores jsonb not null default '{}'::jsonb,
  concept_scores jsonb not null default '{}'::jsonb,
  strengths jsonb not null default '[]'::jsonb,
  weaknesses jsonb not null default '[]'::jsonb,
  recommended_revision jsonb not null default '[]'::jsonb,
  last_generated_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (student_id, subject_id)
);

alter table public.student_learning_profiles enable row level security;
revoke all on table public.student_learning_profiles from anon;
grant select on table public.student_learning_profiles to authenticated;
grant select, insert, update, delete on table public.student_learning_profiles to service_role;

create policy student_learning_profiles_select
on public.student_learning_profiles
for select
to authenticated
using ((select auth.uid()) = student_id or (select private.is_staff()));

create index if not exists assessment_ai_summary_student_idx on public.assessment_ai_summary(student_id, assessment_id);
create index if not exists student_learning_profiles_subject_idx on public.student_learning_profiles(subject_id, student_id);