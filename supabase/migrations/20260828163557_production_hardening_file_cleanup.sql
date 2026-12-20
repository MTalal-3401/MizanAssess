create extension if not exists pg_net;
create extension if not exists pg_cron;

create table if not exists public.system_service_secrets (
  name text primary key,
  secret_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  rotated_at timestamptz not null default now()
);

alter table public.system_service_secrets enable row level security;
revoke all on table public.system_service_secrets from public, anon, authenticated;
grant select on table public.system_service_secrets to service_role;

insert into public.system_service_secrets (name, secret_hash, active, rotated_at)
select
  'attempt_file_cleanup',
  encode(extensions.digest(decrypted_secret, 'sha256'), 'hex'),
  true,
  now()
from vault.decrypted_secrets
where name = 'attempt_file_cleanup_token'
limit 1
on conflict (name) do update
set secret_hash = excluded.secret_hash,
    active = true,
    rotated_at = now();

create index if not exists idx_attempt_files_uploaded_by
  on public.attempt_files(uploaded_by);

create or replace function public.claim_expired_attempt_files(p_limit integer default 100)
returns table (
  id bigint,
  attempt_id bigint,
  question_version_id bigint,
  storage_path text
)
language plpgsql
security invoker
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select af.id
    from public.attempt_files af
    where af.deleted_at is null
      and af.delete_after <= now()
      and af.processing_status in ('pending', 'processed', 'delete_failed')
    order by af.delete_after, af.id
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 100), 500))
  ), claimed as (
    update public.attempt_files af
    set delete_after = now() + interval '10 minutes'
    from candidates c
    where af.id = c.id
    returning af.id, af.attempt_id, af.question_version_id, af.storage_path
  )
  select c.id, c.attempt_id, c.question_version_id, c.storage_path
  from claimed c;
end;
$$;

revoke all on function public.claim_expired_attempt_files(integer) from public, anon, authenticated;
grant execute on function public.claim_expired_attempt_files(integer) to service_role;

create or replace function public.finalize_expired_attempt_file_cleanup(
  p_file_ids bigint[],
  p_deleted boolean
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer := 0;
begin
  if coalesce(cardinality(p_file_ids), 0) = 0 then
    return 0;
  end if;

  with updated as (
    update public.attempt_files af
    set processing_status = case when p_deleted then 'deleted' else 'delete_failed' end,
        processed_at = coalesce(af.processed_at, now()),
        deleted_at = case when p_deleted then now() else null end,
        delete_after = case when p_deleted then now() else now() + interval '1 day' end
    where af.id = any(p_file_ids)
      and af.deleted_at is null
    returning af.id, af.attempt_id, af.question_version_id
  ), logged as (
    insert into public.audit_events (
      actor_id,
      event_type,
      entity_type,
      entity_id,
      details,
      created_at
    )
    select
      null,
      case when p_deleted then 'attempt_file_deleted' else 'attempt_file_cleanup_failed' end,
      'attempt_file',
      u.id::text,
      jsonb_build_object(
        'attemptId', u.attempt_id,
        'questionVersionId', u.question_version_id,
        'reason', 'retention_expired'
      ),
      now()
    from updated u
    returning 1
  )
  select count(*) into v_count from logged;

  return v_count;
end;
$$;

revoke all on function public.finalize_expired_attempt_file_cleanup(bigint[], boolean) from public, anon, authenticated;
grant execute on function public.finalize_expired_attempt_file_cleanup(bigint[], boolean) to service_role;

-- Scheduled external calls are opt-in; no job installed by default.