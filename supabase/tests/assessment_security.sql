-- Disposable, synthetic test; run ONLY against a locally started MizanAssess database.
begin;
do $$ begin
 if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity) then
  raise exception 'An exposed application table lacks row-level security';
 end if;
 if to_regclass('public.practice_sessions') is not null or to_regclass('public.study_texts') is not null or to_regclass('public.prior_exam_attempts') is not null then
  raise exception 'Retired LMS tables remain';
 end if;
 if has_function_privilege('anon','public.claim_attempt_ai_marking(uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.claim_attempt_ai_marking(uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.complete_attempt_ai_marking(bigint,uuid,jsonb,text,text,text,integer,integer,numeric,bigint[])','EXECUTE')
 or has_column_privilege('authenticated','public.attempts','ai_report','SELECT') then
  raise exception 'Privileged report path exposed';
 end if;
 if has_function_privilege('service_role','public.claim_attempt_ai_marking(uuid,uuid)','EXECUTE') then raise exception 'Retired marking endpoint available'; end if;
 if has_column_privilege('authenticated','public.attempt_answers','auto_awarded_marks','SELECT')
 or has_table_privilege('authenticated','public.teacher_reviews','INSERT') then raise exception 'Direct grade path bypasses review/publication RPC'; end if;
end $$;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data)
values
('a0000000-0000-4000-8000-000000000001','fixture-a@example.invalid','authenticated','authenticated','{"role":"student","student_number":"fixture-a"}','{"username":"fixture-a"}'),
('a0000000-0000-4000-8000-000000000002','fixture-b@example.invalid','authenticated','authenticated','{"role":"student","student_number":"fixture-b"}','{"username":"fixture-b","role":"admin"}'),
('a0000000-0000-4000-8000-000000000003','fixture-examiner@example.invalid','authenticated','authenticated','{"role":"teacher"}','{"username":"fixture-examiner"}'),
('a0000000-0000-4000-8000-000000000004','fixture-other-examiner@example.invalid','authenticated','authenticated','{"role":"teacher"}','{"username":"fixture-other-examiner"}');
insert into public.student_profile_details(user_id,profile_completed_at)
values('a0000000-0000-4000-8000-000000000001',now()),('a0000000-0000-4000-8000-000000000002',now());
insert into public.academic_levels(code,name) values('FIXTURE','Synthetic level') returning id as level_id \gset
insert into public.subjects(academic_level_id,code,slug,name) values(:level_id,'FIXTURE-MATH','fixture-math','Synthetic Mathematics') returning id as subject_id \gset
insert into public.subject_modules(subject_id,code,name,position) values(:subject_id,'FIXTURE-MOD','Arithmetic',1) returning id as module_id \gset
insert into public.chapters(subject_id,module_id,code,name,position) values(:subject_id,:module_id,'FIXTURE-UNIT','Addition',1) returning id as chapter_id \gset
insert into public.concepts(chapter_id,name) values(:chapter_id,'Synthetic addition concept') returning id as concept_id \gset
insert into public.subject_enrolments(student_id,subject_id) values('a0000000-0000-4000-8000-000000000001',:subject_id);
insert into public.questions(external_id,subject_id,chapter_id,module_id,concept_id,topic,question_type,question_text,difficulty,marks,suggested_minutes,status,created_by)
values('FIXTURE-Q1',:subject_id,:chapter_id,:module_id,:concept_id,'Addition','short','Explain 2+2.','easy',5,5,'active','a0000000-0000-4000-8000-000000000003') returning id as question_id \gset
insert into public.question_solutions(question_id,suggested_answer,marking_scheme) values(:question_id,'Four','Examiner evaluates reasoning.');
insert into public.questions(external_id,subject_id,chapter_id,module_id,concept_id,topic,question_type,question_text,difficulty,marks,suggested_minutes,status,created_by)
values('FIXTURE-Q2',:subject_id,:chapter_id,:module_id,:concept_id,'Addition','mcq','What is 1+1?','easy',2,1,'active','a0000000-0000-4000-8000-000000000003') returning id as mcq_id \gset
insert into public.question_options(question_id,option_key,option_text) values(:mcq_id,'A','1'),(:mcq_id,'B','2'),(:mcq_id,'C','3'),(:mcq_id,'D','4');
insert into public.question_solutions(question_id,correct_option,suggested_answer,marking_scheme) values(:mcq_id,'B','Two','Award full marks for B.');
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
select public.save_assessment(null,:subject_id,'Synthetic written test','Fixture only',now()-interval '2 minutes',now()-interval '1 minute',now()+interval '1 hour',now()+interval '2 hours',20,'published',array[:question_id,:mcq_id]::bigint[],array['a0000000-0000-4000-8000-000000000001']::uuid[]);
reset role;
select public_id as assessment_uuid from public.assessments where title='Synthetic written test' \gset
select set_config('mizan.fixture.assessment',:'assessment_uuid',true);
select question_version_id as version_id from public.assessment_questions where question_id=:question_id \gset
select question_version_id as mcq_version from public.assessment_questions where question_id=:mcq_id \gset
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
select public.start_assessment_attempt(:'assessment_uuid');
select public_id as attempt_uuid,id as attempt_id from public.attempts where student_id='a0000000-0000-4000-8000-000000000001' \gset
select set_config('mizan.fixture.version', :'version_id', true);
select public.save_attempt_answer(:'attempt_uuid',:version_id,null,'Four is the sum.');
select public.save_attempt_answer(:'attempt_uuid',:mcq_version,'B',null);
select set_config('mizan.fixture.file','a0000000-0000-4000-8000-000000000001/'||:'attempt_uuid'||'/'||:'version_id'||'/fixture.pdf',true);
-- Exercise Storage's SQL RLS, not only the browser's controls.
insert into storage.objects(bucket_id,name) values ('attempt-files',current_setting('mizan.fixture.file'));
do $$ begin
 if not exists(select 1 from storage.objects where bucket_id='attempt-files' and name=current_setting('mizan.fixture.file')) then raise exception 'Candidate cannot read own file'; end if;
end $$;
select public.submit_attempt(:'attempt_uuid');
select set_config('mizan.fixture.attempt',:'attempt_uuid',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'submitted' or payload->'attempt'->>'awardedMarks' is not null then raise exception 'Written results published before review'; end if;
 if exists(select 1 from jsonb_array_elements(payload->'questions') q where q->>'solution' is not null) then raise exception 'Solution released early'; end if;
 if exists(select 1 from jsonb_array_elements(payload->'answers') a where a->>'autoAwardedMarks' is not null) then raise exception 'Partial marks revealed before publication'; end if;
end $$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.attempts where student_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Cross-candidate attempt read'; end if;
 if exists(select 1 from storage.objects where bucket_id='attempt-files' and name=current_setting('mizan.fixture.file')) then raise exception 'Cross-candidate storage object read'; end if;
 if exists(select 1 from public.profiles where user_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Cross-candidate profile read'; end if;
 begin
   perform public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
   raise exception 'Cross-candidate RPC exposed';
 exception when raise_exception then
   if sqlerrm <> 'You do not have access to this attempt' then raise; end if;
 end;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'submitted' or payload->'attempt'->>'awardedMarks' is not null or payload->'attempt'->>'aiReport' is not null then raise exception 'Unapproved result exposed'; end if;
 if payload->'answers'->0->>'aiAwardedMarks' is not null then raise exception 'Candidate can read proposal marks'; end if;
end $$;
do $$ begin
 begin
  perform public.finalize_attempt_marking(current_setting('mizan.fixture.attempt')::uuid,array[current_setting('mizan.fixture.version')::bigint],array[5]::numeric[],array['Invalid']::text[],'Forbidden');
  raise exception 'Candidate could publish a grade';
 exception when raise_exception then
  if sqlerrm <> 'Active teacher access is required' then raise; end if;
 end;
end $$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000004',true);
do $$ begin
 begin
  perform public.finalize_attempt_marking(current_setting('mizan.fixture.attempt')::uuid,array[current_setting('mizan.fixture.version')::bigint],array[5]::numeric[],array['Invalid']::text[],'Forbidden');
  raise exception 'Non-owner teacher could publish a grade';
 exception when raise_exception then
  if sqlerrm <> 'Only the assessment teacher can publish this result' then raise; end if;
 end;
end $$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
select public.finalize_attempt_marking(:'attempt_uuid',array[:version_id]::bigint[],array[4]::numeric[],array['Examiner verified the answer.']::text[],'Reviewed by examiner.');
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'marked' or (payload->'attempt'->>'awardedMarks')::numeric is distinct from 6 or payload->'attempt'->>'finalMarkSource' is distinct from 'teacher' then raise exception 'Examiner final grade did not publish'; end if;
 if payload->'attempt'->>'aiReport' is not null then raise exception 'Private draft visible to candidate after publication'; end if;
 if exists(select 1 from jsonb_array_elements(payload->'questions') q where q->>'solution' is not null) then raise exception 'Scheduled answer key leaked'; end if;
end $$;
reset role;
do $$ begin
 if not exists(select 1 from public.audit_events where entity_id=current_setting('mizan.fixture.attempt') and event_type='attempt_started' and actor_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Missing start audit'; end if;
 if not exists(select 1 from public.audit_events where entity_id=current_setting('mizan.fixture.attempt') and event_type='attempt_submitted' and actor_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Missing submit audit'; end if;
 if not exists(select 1 from public.audit_events where entity_id=current_setting('mizan.fixture.attempt') and event_type='attempt_marked' and actor_id='a0000000-0000-4000-8000-000000000003') then raise exception 'Missing examiner audit'; end if;
 if not exists(select 1 from public.audit_events where entity_id=current_setting('mizan.fixture.assessment') and event_type='assessment_created') then raise exception 'Missing assessment publication audit'; end if;
 if exists(select 1 from storage.buckets where id='attempt-files' and public) then raise exception 'Attempt file bucket is public'; end if;
end $$;
rollback;
