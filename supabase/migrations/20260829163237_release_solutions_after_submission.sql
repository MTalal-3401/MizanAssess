do $migration$
declare
  v_definition text;
  v_old text := E'and at.status = ''marked''\n              and a.solution_release_at is not null';
  v_new text := E'and at.submitted_at is not null\n              and at.status in (''submitted'', ''marking'', ''review'', ''marked'')\n              and a.solution_release_at is not null';
begin
  select pg_get_functiondef(p.oid)
    into v_definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname = 'build_attempt_payload'
    and pg_get_function_identity_arguments(p.oid) = 'target_attempt_id bigint';

  if v_definition is null then
    raise exception 'private.build_attempt_payload(bigint) was not found';
  end if;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected marked-only solution-release condition was not found';
  end if;

  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end;
$migration$;
