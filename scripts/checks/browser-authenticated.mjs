// Disposable local stack only: real Auth, PostgREST, Storage and browser service APIs.
import {chromium} from 'playwright';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
const origin='http://127.0.0.1:54321';
assert.equal(process.env.API_URL,origin);
assert(process.env.SERVICE_ROLE_KEY);
const password=randomBytes(24).toString('base64url')+'Aa1!';
async function createUser(username,role){
 const email=username+'@candidate.invalid';
 const response=await fetch(origin+'/auth/v1/admin/users',{method:'POST',headers:{apikey:process.env.SERVICE_ROLE_KEY,Authorization:'Bearer '+process.env.SERVICE_ROLE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true,app_metadata:{role,student_number:role==='student'?username:undefined},user_metadata:{username,display_name:username,must_change_password:false}})});
 if(!response.ok)throw Error('Local Auth fixture creation failed: '+response.status);
 const user=await response.json();assert.match(user.id,/^[a-f0-9-]{36}$/);return {email,id:user.id};
}
const teacher=await createUser('browser-examiner','teacher');
const candidate=await createUser('browser-candidate','student');
const outsider=await createUser('browser-outsider','student');
const sql=`
insert into public.student_profile_details(user_id,profile_completed_at) values ('${candidate.id}',now()),('${outsider.id}',now()) on conflict(user_id) do update set profile_completed_at=excluded.profile_completed_at;
with l as (insert into public.academic_levels(code,name) values('BROWSER','Synthetic browser fixture') returning id)
insert into public.subjects(academic_level_id,code,slug,name) select id,'BROWSER-MATH','browser-math','Synthetic math' from l;
insert into public.subject_modules(subject_id,code,name,position) select id,'BROWSER-M','Synthetic module',1 from public.subjects where code='BROWSER-MATH';
insert into public.chapters(subject_id,module_id,code,name,position) select subject_id,id,'BROWSER-U','Synthetic unit',1 from public.subject_modules where code='BROWSER-M';
insert into public.concepts(chapter_id,name) select id,'Synthetic concept' from public.chapters where code='BROWSER-U';
insert into public.subject_enrolments(student_id,subject_id) select '${candidate.id}',id from public.subjects where code='BROWSER-MATH';
insert into public.questions(external_id,subject_id,chapter_id,module_id,concept_id,topic,question_type,question_text,difficulty,marks,suggested_minutes,status,created_by)
select 'BROWSER-Q',c.subject_id,c.id,c.module_id,k.id,'Addition','short','Explain 2+3.','easy',5,5,'active','${teacher.id}' from public.chapters c join public.concepts k on k.chapter_id=c.id where c.code='BROWSER-U';
insert into public.question_solutions(question_id,suggested_answer,marking_scheme) select id,'Five','Examiner reviews reasoning' from public.questions where external_id='BROWSER-Q';
select subject_id||','||id from public.questions where external_id='BROWSER-Q';
`;
const seed=spawnSync('psql',['-X','-qAt','-v','ON_ERROR_STOP=1','postgresql://postgres:postgres@127.0.0.1:54322/postgres'],{input:sql,encoding:'utf8'});
if(seed.status!==0)throw Error('Local catalog fixture failed: '+seed.stderr);
const [subjectId,questionId]=seed.stdout.trim().split('\n').at(-1).split(',').map(Number);
assert(subjectId&&questionId);
const browser=await chromium.launch({headless:true});
try{
 async function login(user,role){
  const page=await browser.newPage();
  await page.goto('http://127.0.0.1:8080/',{waitUntil:'load'});
  if(role==='teacher')await page.locator('[data-mode="teacher"]').click();
  await page.locator('#loginId').fill(user.email.split('@')[0]);
  await page.locator('#loginPassword').fill(password);
  await page.locator('#loginForm button[type="submit"]').click();
  await page.waitForFunction(expected=>state.user?.role===expected,role,{timeout:30000});
  return page;
 }
 const examinerPage=await login(teacher,'teacher');
 const candidatePage=await login(candidate,'student');
 const outsiderPage=await login(outsider,'student');
 const now=Date.now();
 const assessment=await examinerPage.evaluate(async values=>window.MAM_SUPABASE.saveAssessment(values),{
  subjectId,questionIds:[questionId],title:'Synthetic browser assessment',instructions:'Fixture only',
  announcementAt:new Date(now-120000).toISOString(),releaseAt:new Date(now-60000).toISOString(),
  deadlineAt:new Date(now+3600000).toISOString(),solutionReleaseAt:new Date(now+7200000).toISOString(),durationMinutes:20,status:'published'
 });
 const attempt=await candidatePage.evaluate(id=>window.MAM_SUPABASE.startAssessmentAttempt(id),assessment.publicId);
 const attemptPublicId=attempt.attempt.publicId;const questionVersionId=attempt.questions[0].versionId;
 assert.equal(attempt.attempt.status,'in_progress');assert.equal(attempt.questions[0].solution,null);
 await candidatePage.evaluate(async v=>window.MAM_SUPABASE.saveAttemptAnswer({...v,textAnswer:'Five.'}),{attemptPublicId,questionVersionId});
 const file=await candidatePage.evaluate(async v=>{
  const pdf=new window.jspdf.jsPDF();pdf.text('Synthetic answer page',10,10);
  return window.MAM_SUPABASE.uploadAttemptFile({...v,file:new File([pdf.output('arraybuffer')],'fixture.pdf',{type:'application/pdf'})});
 },{attemptPublicId,questionVersionId});
 assert(file.id);
 const submitted=await candidatePage.evaluate(id=>window.MAM_SUPABASE.submitAttempt(id),attemptPublicId);
 assert.equal(submitted.attempt.status,'submitted');assert.equal(submitted.attempt.marks,null);
 const access=await outsiderPage.evaluate(async v=>{
  const denies=async fn=>{try{await fn();return false}catch{return true}};
  return {attempt:await denies(()=>window.MAM_SUPABASE.getAssessmentAttempt(v.attemptPublicId)),file:await denies(()=>window.MAM_SUPABASE.getAttemptFileUrl(v.fileId))};
 },{attemptPublicId,fileId:file.id});
 assert(access.attempt&&access.file);
 const examinerFile=await examinerPage.evaluate(async id=>window.MAM_SUPABASE.getAttemptFileUrl(id),file.id);
 assert(typeof examinerFile==='string'&&examinerFile.includes('127.0.0.1'));
 await examinerPage.evaluate(id=>openTeacherAttempt(id),attemptPublicId);
 await examinerPage.locator('#mark-'+questionVersionId).fill('4');
 await examinerPage.locator('#feedback-'+questionVersionId).fill('Correct calculation.');
 await examinerPage.locator('#examinerComment').fill('Examiner verified.');
 await examinerPage.locator('#publishMarkedResult').click();
 await examinerPage.waitForFunction(()=>state.attemptDetail?.attempt?.status==='marked',{},{timeout:30000});
 const reviewed=await candidatePage.evaluate(id=>window.MAM_SUPABASE.getAssessmentAttempt(id),attemptPublicId);
 await candidatePage.evaluate(id=>openResult(id),attemptPublicId);
 assert.match(await candidatePage.locator('.result-score-box').innerText(),/4\/5/);
 assert.equal(reviewed.attempt.marks,4);assert.equal(reviewed.attempt.finalMarkSource,'teacher');assert.equal(reviewed.questions[0].solution,null);
 console.log('Local real Auth, browser service, upload, denial of cross-candidate access, manual grade publication and scheduled solutions passed.');
}finally{await browser.close()}
