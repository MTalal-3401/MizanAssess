-- V5 persistence foundation: durable enrolment requests and profile updates.
-- This migration is designed for the existing free-plan production project.

create table public.subject_enrolment_requests (
  id bigint generated always as identity primary key,
  student_id uuid not null references public.profiles(user_id) on delete cascade,
  subject_id bigint not null references public.subjects(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.profiles(user_id),
  decision_note text,
  updated_at timestamptz not null default now(),
  constraint subject_enrolment_requests_decision_state check (
    (status = 'pending' and decided_at is null and decided_by is null)
    or
    (status = 'cancelled' and decided_at is not null and decided_by is null)
    or
    (status in ('approved', 'rejected') and decided_at is not null and decided_by is not null)
  ),
  constraint subject_enrolment_requests_note_length
    check (decision_note is null or char_length(decision_note) <= 1000)
);

create unique index subject_enrolment_requests_one_pending_idx
  on public.subject_enrolment_requests(student_id, subject_id)
  where status = 'pending';
create index subject_enrolment_requests_student_idx
  on public.subject_enrolment_requests(student_id, requested_at desc);
create index subject_enrolment_requests_subject_idx
  on public.subject_enrolment_requests(subject_id, requested_at desc);
create index subject_enrolment_requests_status_idx
  on public.subject_enrolment_requests(status, requested_at);
create index subject_enrolment_requests_decided_by_idx
  on public.subject_enrolment_requests(decided_by)
  where decided_by is not null;

create trigger subject_enrolment_requests_set_updated_at
before update on public.subject_enrolment_requests
for each row execute function private.set_updated_at();

alter table public.subject_enrolment_requests enable row level security;

revoke all on table public.subject_enrolment_requests from public, anon, authenticated;
revoke all on sequence public.subject_enrolment_requests_id_seq from public, anon, authenticated;
grant select on table public.subject_enrolment_requests to authenticated;

create policy "read own or staff enrolment requests"
on public.subject_enrolment_requests
for select
to authenticated
using (
  student_id = (select auth.uid())
  or (select private.is_staff())
);

create or replace function public.request_subject_enrolment(p_subject_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := (select auth.uid());
  v_request_id bigint;
  v_role text;
  v_active boolean;
begin
  if v_student_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select p.role, p.active
    into v_role, v_active
  from public.profiles p
  where p.user_id = v_student_id;

  if not found or v_role <> 'student' or not coalesce(v_active, false) then
    raise exception 'Only an active student can request enrolment.' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.student_profile_details d
    where d.user_id = v_student_id
      and d.profile_completed_at is not null
  ) then
    raise exception 'Complete your profile before requesting enrolment.' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.subjects s
    where s.id = p_subject_id and s.active
  ) then
    raise exception 'The selected subject is not available.' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.subject_enrolments e
    where e.student_id = v_student_id
      and e.subject_id = p_subject_id
      and e.active
  ) then
    raise exception 'You are already enrolled in this subject.' using errcode = '23505';
  end if;

  insert into public.subject_enrolment_requests(student_id, subject_id)
  values (v_student_id, p_subject_id)
  on conflict (student_id, subject_id) where status = 'pending'
  do nothing
  returning id into v_request_id;

  if v_request_id is null then
    select r.id
      into v_request_id
    from public.subject_enrolment_requests r
    where r.student_id = v_student_id
      and r.subject_id = p_subject_id
      and r.status = 'pending';

    return jsonb_build_object(
      'id', v_request_id,
      'status', 'pending',
      'already_pending', true
    );
  end if;

  insert into public.audit_events(actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student_id,
    'enrolment_requested',
    'subject_enrolment_request',
    v_request_id::text,
    jsonb_build_object('student_id', v_student_id, 'subject_id', p_subject_id)
  );

  return jsonb_build_object(
    'id', v_request_id,
    'status', 'pending',
    'already_pending', false
  );
end;
$$;

create or replace function public.cancel_subject_enrolment_request(p_request_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student_id uuid := (select auth.uid());
  v_request public.subject_enrolment_requests%rowtype;
begin
  if v_student_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select * into v_request
  from public.subject_enrolment_requests r
  where r.id = p_request_id
    and r.student_id = v_student_id
    and r.status = 'pending'
  for update;

  if not found then
    raise exception 'The pending enrolment request was not found.' using errcode = 'P0002';
  end if;

  update public.subject_enrolment_requests
  set status = 'cancelled',
      decided_at = now(),
      decided_by = null,
      decision_note = 'Cancelled by student.'
  where id = v_request.id;

  insert into public.audit_events(actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student_id,
    'enrolment_cancelled',
    'subject_enrolment_request',
    v_request.id::text,
    jsonb_build_object('student_id', v_student_id, 'subject_id', v_request.subject_id)
  );

  return jsonb_build_object('id', v_request.id, 'status', 'cancelled');
end;
$$;

create or replace function public.decide_subject_enrolment_request(
  p_request_id bigint,
  p_decision text,
  p_decision_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_decision text := lower(btrim(coalesce(p_decision, '')));
  v_note text := nullif(btrim(p_decision_note), '');
  v_request public.subject_enrolment_requests%rowtype;
  v_enrolment_id bigint;
begin
  if v_actor_id is null or not private.is_staff() then
    raise exception 'Teacher access is required.' using errcode = '42501';
  end if;

  if v_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.' using errcode = '22023';
  end if;

  if v_note is not null and char_length(v_note) > 1000 then
    raise exception 'The decision note is too long.' using errcode = '22023';
  end if;

  select * into v_request
  from public.subject_enrolment_requests r
  where r.id = p_request_id and r.status = 'pending'
  for update;

  if not found then
    raise exception 'The pending enrolment request was not found.' using errcode = 'P0002';
  end if;

  if v_decision = 'approved' then
    insert into public.subject_enrolments(student_id, subject_id, active, enrolled_at)
    values (v_request.student_id, v_request.subject_id, true, now())
    on conflict (student_id, subject_id) do update
    set active = true,
        enrolled_at = now()
    returning id into v_enrolment_id;
  end if;

  update public.subject_enrolment_requests
  set status = v_decision,
      decided_at = now(),
      decided_by = v_actor_id,
      decision_note = v_note
  where id = v_request.id;

  insert into public.audit_events(actor_id, event_type, entity_type, entity_id, details)
  values (
    v_actor_id,
    case when v_decision = 'approved' then 'enrolment_approved' else 'enrolment_rejected' end,
    'subject_enrolment_request',
    v_request.id::text,
    jsonb_build_object(
      'student_id', v_request.student_id,
      'subject_id', v_request.subject_id,
      'decision', v_decision,
      'decision_note', v_note,
      'enrolment_id', v_enrolment_id
    )
  );

  return jsonb_build_object(
    'id', v_request.id,
    'status', v_decision,
    'enrolment_id', v_enrolment_id
  );
end;
$$;

create or replace function public.update_student_account(
  p_student_user_id uuid,
  p_display_name text,
  p_phone text,
  p_contact_email text,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_role text;
  v_before jsonb;
  v_after jsonb;
begin
  if v_actor_id is null or not private.is_staff() then
    raise exception 'Teacher access is required.' using errcode = '42501';
  end if;

  if nullif(btrim(p_display_name), '') is null or char_length(btrim(p_display_name)) > 120 then
    raise exception 'A valid display name is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_phone), '') is not null and char_length(btrim(p_phone)) > 40 then
    raise exception 'The phone number is too long.' using errcode = '22023';
  end if;
  if nullif(btrim(p_contact_email), '') is not null
     and btrim(p_contact_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid contact email is required.' using errcode = '22023';
  end if;

  select p.role,
         jsonb_build_object(
           'display_name', p.display_name,
           'phone', d.phone,
           'contact_email', d.contact_email,
           'active', p.active
         )
    into v_role, v_before
  from public.profiles p
  left join public.student_profile_details d on d.user_id = p.user_id
  where p.user_id = p_student_user_id
  for update of p;

  if not found or v_role <> 'student' then
    raise exception 'The student profile was not found.' using errcode = 'P0002';
  end if;

  update public.profiles
  set display_name = btrim(p_display_name),
      active = coalesce(p_active, false),
      updated_at = now()
  where user_id = p_student_user_id;

  insert into public.student_profile_details(user_id, phone, contact_email, updated_at)
  values (
    p_student_user_id,
    nullif(btrim(p_phone), ''),
    lower(nullif(btrim(p_contact_email), '')),
    now()
  )
  on conflict (user_id) do update
  set phone = excluded.phone,
      contact_email = excluded.contact_email,
      updated_at = excluded.updated_at;

  v_after := jsonb_build_object(
    'display_name', btrim(p_display_name),
    'phone', nullif(btrim(p_phone), ''),
    'contact_email', lower(nullif(btrim(p_contact_email), '')),
    'active', coalesce(p_active, false)
  );

  insert into public.audit_events(actor_id, event_type, entity_type, entity_id, details)
  values (
    v_actor_id,
    'student_updated',
    'profile',
    p_student_user_id::text,
    jsonb_build_object('old_values', v_before, 'new_values', v_after)
  );

  return v_after || jsonb_build_object('user_id', p_student_user_id);
end;
$$;

create or replace function public.update_my_profile(
  p_display_name text,
  p_phone text,
  p_contact_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_active boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select p.role, p.active into v_role, v_active
  from public.profiles p
  where p.user_id = v_user_id;

  if not found or not coalesce(v_active, false) then
    raise exception 'An active profile is required.' using errcode = '42501';
  end if;

  if nullif(btrim(p_display_name), '') is null or char_length(btrim(p_display_name)) > 120 then
    raise exception 'A valid display name is required.' using errcode = '22023';
  end if;
  if nullif(btrim(p_phone), '') is not null and char_length(btrim(p_phone)) > 40 then
    raise exception 'The phone number is too long.' using errcode = '22023';
  end if;
  if nullif(btrim(p_contact_email), '') is not null
     and btrim(p_contact_email) !~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'A valid contact email is required.' using errcode = '22023';
  end if;

  update public.profiles
  set display_name = btrim(p_display_name),
      updated_at = now()
  where user_id = v_user_id;

  insert into public.student_profile_details(user_id, phone, contact_email, updated_at)
  values (
    v_user_id,
    nullif(btrim(p_phone), ''),
    lower(nullif(btrim(p_contact_email), '')),
    now()
  )
  on conflict (user_id) do update
  set phone = excluded.phone,
      contact_email = excluded.contact_email,
      updated_at = excluded.updated_at;

  insert into public.audit_events(actor_id, event_type, entity_type, entity_id, details)
  values (
    v_user_id,
    'profile_updated',
    'profile',
    v_user_id::text,
    jsonb_build_object('role', v_role)
  );

  return jsonb_build_object(
    'user_id', v_user_id,
    'display_name', btrim(p_display_name),
    'phone', nullif(btrim(p_phone), ''),
    'contact_email', lower(nullif(btrim(p_contact_email), ''))
  );
end;
$$;

revoke all on function public.request_subject_enrolment(bigint) from public, anon, authenticated;
revoke all on function public.cancel_subject_enrolment_request(bigint) from public, anon, authenticated;
revoke all on function public.decide_subject_enrolment_request(bigint, text, text) from public, anon, authenticated;
revoke all on function public.update_student_account(uuid, text, text, text, boolean) from public, anon, authenticated;
revoke all on function public.update_my_profile(text, text, text) from public, anon, authenticated;

grant execute on function public.request_subject_enrolment(bigint) to authenticated;
grant execute on function public.cancel_subject_enrolment_request(bigint) to authenticated;
grant execute on function public.decide_subject_enrolment_request(bigint, text, text) to authenticated;
grant execute on function public.update_student_account(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.update_my_profile(text, text, text) to authenticated;

comment on table public.subject_enrolment_requests
is 'Durable student subject-access requests and teacher decisions.';
comment on function public.update_student_account(uuid, text, text, text, boolean)
is 'Teacher-only student identity, contact and active-status update with audit logging.';

