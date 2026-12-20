-- PRC / rule-marked MCQ performance narratives: separate from authoritative marks and AI marking.
-- Only the server service role can create or replace a report. Students may read only their own.
begin;
create table if not exists public.attempt_performance_reports (
  attempt_id bigint primary key references public.attempts(id) on delete cascade,
  source_fingerprint text not null,
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  provider text not null default 'openai',
  model text not null,
  generated_at timestamptz not null default now()
);
alter table public.attempt_performance_reports enable row level security;
revoke all on table public.attempt_performance_reports from public, anon, authenticated;
grant select on table public.attempt_performance_reports to authenticated;
grant select, insert, update, delete on table public.attempt_performance_reports to service_role;
create policy "read own or staff MCQ performance report"
on public.attempt_performance_reports for select to authenticated
using (exists (
  select 1 from public.attempts a
  where a.id = attempt_id
    and (a.student_id = (select auth.uid()) or (select private.is_staff()))
));
commit;
