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
 if not has_function_privilege('service_role','public.claim_attempt_ai_marking(uuid,uuid)','EXECUTE') then raise exception 'Service cannot claim'; end if;
end $$;
insert into auth.users(id,email,aud,role,raw_app_meta_data,raw_user_meta_data)
values
('a0000000-0000-4000-8000-000000000001','fixture-a@example.invalid','authenticated','authenticated','{"role":"student","student_number":"fixture-a"}','{"username":"fixture-a"}'),
('a0000000-0000-4000-8000-000000000002','fixture-b@example.invalid','authenticated','authenticated','{"role":"student","student_number":"fixture-b"}','{"username":"fixture-b","role":"admin"}'),
('a0000000-0000-4000-8000-000000000003','fixture-examiner@example.invalid','authenticated','authenticated','{"role":"teacher"}','{"username":"fixture-examiner"}');
insert into public.student_profile_details(user_id,profile_completed_at)
values('a0000000-0000-4000-8000-000000000001',now()),('a0000000-0000-4000-8000-000000000002',now());
insert into public.academic_levels(code,name) values('FIXTURE','Synthetic level') returning id as level_id \gset
insert into public.subjects(academic_level_id,code,slug,name) values(:level_id,'FIXTURE-MATH','fixture-math','Synthetic Mathematics') returning id as subject_id \gset
insert into public.subject_modules(subject_id,code,name,position) values(:subject_id,'FIXTURE-MOD','Arithmetic',1) returning id as module_id \gset
insert into public.chapters(subject_id,module_id,code,name,position) values(:subject_id,:module_id,'FIXTURE-UNIT','Addition',1) returning id as chapter_id \gset
insert into public.subject_enrolments(student_id,subject_id) values('a0000000-0000-4000-8000-000000000001',:subject_id);
insert into public.questions(external_id,subject_id,chapter_id,module_id,topic,question_type,question_text,difficulty,marks,suggested_minutes,status,created_by)
values('FIXTURE-Q1',:subject_id,:chapter_id,:module_id,'Addition','short','Explain 2+2.','easy',5,5,'active','a0000000-0000-4000-8000-000000000003') returning id as question_id \gset
insert into public.question_solutions(question_id,suggested_answer,marking_scheme) values(:question_id,'Four','Examiner evaluates reasoning.');
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
select public.save_assessment(null,:subject_id,'Synthetic written test','Fixture only',now()-interval '2 minutes',now()-interval '1 minute',now()+interval '1 hour',now()+interval '2 hours',20,'published',array[:question_id]::bigint[],array['a0000000-0000-4000-8000-000000000001']::uuid[]);
reset role;
select public_id as assessment_uuid from public.assessments where title='Synthetic written test' \gset
select question_version_id as version_id from public.assessment_questions where question_id=:question_id \gset
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
select public.start_assessment_attempt(:'assessment_uuid');
select public_id as attempt_uuid,id as attempt_id from public.attempts where student_id='a0000000-0000-4000-8000-000000000001' \gset
select public.save_attempt_answer(:'attempt_uuid',:version_id,null,'Four is the sum.');
select public.submit_attempt(:'attempt_uuid');
select set_config('mizan.fixture.attempt',:'attempt_uuid',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'submitted' or payload->'attempt'->>'awardedMarks' is not null then raise exception 'Written results published before review'; end if;
 if payload->'questions'->0->>'solution' is not null then raise exception 'Solution released early'; end if;
end $$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.attempts where student_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Cross-candidate attempt read'; end if;
 if exists(select 1 from public.profiles where user_id='a0000000-0000-4000-8000-000000000001') then raise exception 'Cross-candidate profile read'; end if;
 begin
   perform public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
   raise exception 'Cross-candidate RPC exposed';
 exception when raise_exception then
   if sqlerrm <> 'You do not have access to this attempt' then raise; end if;
 end;
end $$;
reset role;
set local role service_role;
select public.claim_attempt_ai_marking(:'attempt_uuid','a0000000-0000-4000-8000-000000000001');
select public.complete_attempt_ai_marking(:attempt_id,'a0000000-0000-4000-8000-000000000001',
 jsonb_build_object('overall_summary','Mock only','questions',jsonb_build_array(jsonb_build_object('question_version_id',:version_id,'marks_awarded',0,'confidence',0,'feedback','Mock only','review_required',true))),
 'mock','fixture','fixture',0,0,0,array[]::bigint[]);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'submitted' or payload->'attempt'->>'awardedMarks' is not null or payload->'attempt'->>'aiReport' is not null then raise exception 'Unapproved mock result exposed'; end if;
 if payload->'answers'->0->>'aiAwardedMarks' is not null then raise exception 'Candidate can read proposal marks'; end if;
end $$;
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000003',true);
select public.finalize_attempt_marking(:'attempt_uuid',array[:version_id]::bigint[],array[4]::numeric[],array['Examiner verified the answer.']::text[],'Reviewed by examiner.');
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
do $$ declare payload jsonb; begin
 payload:=public.get_assessment_attempt(current_setting('mizan.fixture.attempt')::uuid);
 if payload->'attempt'->>'status' is distinct from 'marked' or (payload->'attempt'->>'awardedMarks')::numeric is distinct from 4 or payload->'attempt'->>'finalMarkSource' is distinct from 'teacher' then raise exception 'Examiner final grade did not publish'; end if;
 if payload->'attempt'->>'aiReport' is not null then raise exception 'Mock draft visible to candidate after publication'; end if;
end $$;
reset role;
rollback;
