-- Some local Supabase installations do not define this platform helper.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role';
  end if;
end $$;

alter function public.import_question_batch(text, text, jsonb) security invoker;

