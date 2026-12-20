-- Minimal candidate profile completion.

create table if not exists public.student_profile_details (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  phone text,
  contact_email text,
  profile_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_profile_details_phone_length
    check (phone is null or char_length(phone) <= 40),
  constraint student_profile_details_email_length
    check (contact_email is null or char_length(contact_email) <= 254),
  constraint student_profile_details_email_shape
    check (contact_email is null or contact_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
);

alter table public.student_profile_details enable row level security;

revoke all on table public.student_profile_details from anon, authenticated;

grant select, insert, update on table public.student_profile_details to authenticated;
grant update (display_name) on table public.profiles to authenticated;

drop policy if exists "Students and staff can view profile details" on public.student_profile_details;
create policy "Students and staff can view profile details"
  on public.student_profile_details
  for select
  to authenticated
  using (
    (select auth.uid()) = user_id
    or (select private.is_staff())
  );

drop policy if exists "Students can insert their profile details" on public.student_profile_details;
create policy "Students can insert their profile details"
  on public.student_profile_details
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Students can update their profile details" on public.student_profile_details;
create policy "Students can update their profile details"
  on public.student_profile_details
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create or replace function public.complete_student_onboarding(
  p_display_name text,
  p_phone text,
  p_contact_email text,
  p_attempts jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_profile_role text;
  v_profile_active boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.' using errcode = '42501';
  end if;

  select p.role, p.active
    into v_profile_role, v_profile_active
  from public.profiles as p
  where p.user_id = v_user_id;

  if not found or v_profile_role <> 'student' or not coalesce(v_profile_active, false) then
    raise exception 'Only an active student can complete this profile.' using errcode = '42501';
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

  if coalesce(p_attempts, '[]'::jsonb) <> '[]'::jsonb then
    raise exception 'External examination history is not collected.' using errcode = '22023';
  end if;

  update public.profiles
  set display_name = btrim(p_display_name),
      updated_at = now()
  where user_id = v_user_id;

  insert into public.student_profile_details (
    user_id,
    phone,
    contact_email,
    profile_completed_at,
    updated_at
  )
  values (
    v_user_id,
    nullif(btrim(p_phone), ''),
    lower(nullif(btrim(p_contact_email), '')),
    now(),
    now()
  )
  on conflict (user_id) do update
  set phone = excluded.phone,
      contact_email = excluded.contact_email,
      profile_completed_at = excluded.profile_completed_at,
      updated_at = excluded.updated_at;

  return jsonb_build_object(
    'completed', true,
    'attempt_count', 0
  );
end;
$$;

revoke all on function public.complete_student_onboarding(text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.complete_student_onboarding(text, text, text, jsonb)
  to authenticated;

