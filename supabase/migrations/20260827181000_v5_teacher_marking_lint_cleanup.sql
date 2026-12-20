-- Remove the redundant declaration reported by plpgsql_check. Integer FOR
-- loops declare their iterator automatically, so the explicit variable is
-- unused and shadows that iterator.

do $migration$
declare
  v_definition text;
  v_clean_definition text;
begin
  select pg_get_functiondef(p.oid)
  into v_definition
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'finalize_attempt_marking'
    and pg_get_function_identity_arguments(p.oid) = 'p_attempt_public_id uuid, p_question_version_ids bigint[], p_marks numeric[], p_feedback text[], p_examiner_comment text';

  if v_definition is null then
    raise exception 'finalize_attempt_marking was not found';
  end if;

  v_clean_definition := regexp_replace(
    v_definition,
    E'\n[[:space:]]*v_index integer;\n',
    E'\n'
  );
  if v_clean_definition = v_definition then
    raise exception 'The redundant v_index declaration was not found';
  end if;
  execute v_clean_definition;
end;
$migration$;

notify pgrst, 'reload schema';
