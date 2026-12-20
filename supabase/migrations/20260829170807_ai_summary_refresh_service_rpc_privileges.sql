alter function public.claim_ai_summary_refresh_jobs(integer) security definer;
alter function public.complete_ai_summary_refresh_job(bigint) security definer;
alter function public.fail_ai_summary_refresh_job(bigint, text) security definer;

revoke all on function public.claim_ai_summary_refresh_jobs(integer) from public, anon, authenticated;
revoke all on function public.complete_ai_summary_refresh_job(bigint) from public, anon, authenticated;
revoke all on function public.fail_ai_summary_refresh_job(bigint, text) from public, anon, authenticated;
grant execute on function public.claim_ai_summary_refresh_jobs(integer) to service_role;
grant execute on function public.complete_ai_summary_refresh_job(bigint) to service_role;
grant execute on function public.fail_ai_summary_refresh_job(bigint, text) to service_role;
