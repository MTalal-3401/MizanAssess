
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('assets/js/assessments-ui.js','utf8');
const aiSource=fs.readFileSync('assets/js/teacher-ai-marking-review-ui.js','utf8');

const escape=value=>String(value??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const assessment={id:'assessment-1',title:'Phase 2 QA — Full Assessment Lifecycle',subjectId:'subject-1',chapterIds:[],questionIds:['q1'],marks:5,status:'published',releaseAt:'2026-10-20T01:00:00Z',deadlineAt:'2026-11-04T14:00:00Z'};
const attempt=(id,studentId,status,marks,source,aiMarkedAt=null)=>({
  id,studentId,assessmentId:assessment.id,subjectId:'subject-1',
  status,marks,maxMarks:5,finalMarkSource:source,
  aiMarkedAt,submittedAt:'2026-10-22T05:10:00Z',startedAt:'2026-10-22T05:09:00Z'
});
const data={
  assessments:[assessment],
  subjects:[{id:'subject-1',name:'Testing Subject',code:'QA-DSR',active:true}],
  chapters:[],
  students:[{id:'stu-one',name:'First Student',crn:'000001'},{id:'stu-two',name:'Second Student',crn:'000002'}],
  attempts:[
    attempt('teacher-marked','stu-one','marked',3,'teacher'),
    attempt('second-marked','stu-two','marked',5,'teacher'),
    attempt('rules-marked','stu-one','marked',31,'rules'),
    attempt('ai-marked','stu-one','marked',4,'ai','2026-10-22T05:20:00Z'),
    attempt('ai-review','stu-two','review',null,null,'2026-10-22T05:22:00Z'),
    attempt('waiting','stu-one','submitted',null,null),
    attempt('running','stu-two','in_progress',null,null)
  ]
};
const context={
  window:null, data, state:{user:{role:'teacher'}}, console,
  renderAssessments:()=>'<div>base</div>',
  pageHead:()=>'<header>Assessments</header>',h:escape,
  fmt:v=>String(v||'').slice(0,10),render(){},
  getAssessment:id=>data.assessments.find(a=>a.id===id),
  getStudent:id=>data.students.find(s=>s.id===id),
  getSubject:id=>data.subjects.find(s=>s.id===id),
  getChapter:id=>data.chapters.find(c=>c.id===id),
  assessmentStatus:()=> 'Open',
  assessmentStatusClass:()=> 'accepted'
};
context.window=context;
vm.createContext(context);
vm.runInContext(source,context,{filename:'real-assessments-ui.js'});
vm.runInContext(aiSource,context,{filename:'real-ai-review-ui.js'});
// Teacher dashboards no longer duplicate every attempt or a separate AI-marked table.
// Pending written marking remains; completed results remain accessible per student.
const html=context.renderAssessments();
assert.match(html,/Marking queue/,'Teacher marking queue must remain visible');
assert.doesNotMatch(html,/All Student Attempts/,'Redundant all-attempts dashboard must be removed');
assert.doesNotMatch(html,/AI-marked student attempts/,'Redundant AI-marked attempts dashboard must be removed');
assert.doesNotMatch(html,/teacher-attempt-history-panel/);
assert.doesNotMatch(html,/ai-marking-review-panel/);
assert.match(html,/openTeacherAttempt\('waiting'\)/,'Pending written work must remain openable');
assert.match(html,/openTeacherAttempt\('ai-review'\)/,'AI review work must remain openable');
assert.doesNotMatch(html,/openTeacherAttempt\('rules-marked'\)/,'Completed MCQ rows belong on the individual student profile, not a duplicate table');

const injected=attempt('malicious','stu-one','submitted',null,null);
injected.assessmentId='unknown';
injected.assessmentTitle='<script>alert(1)</script>';
data.attempts.push(injected);
const withInjected=context.renderAssessments();
assert.match(withInjected,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/,'Marking queue must HTML-escape untrusted assessment titles');
assert.doesNotMatch(withInjected,/<script>alert\(1\)<\/script>/);
console.log('Teacher assessment: duplicate panels removed; submitted/AI-review marking queue and escaping preserved.');
