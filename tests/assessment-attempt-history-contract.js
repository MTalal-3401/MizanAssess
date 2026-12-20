'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('assets/js/assessments-ui.js','utf8');
const historySource=fs.readFileSync('assets/js/assessment-attempt-history.js','utf8');
const serviceSource=fs.readFileSync('assets/js/supabase-service.js','utf8');
const aiSource=fs.readFileSync('assets/js/teacher-ai-marking-review-ui.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const css=fs.readFileSync('assets/css/assessment-attempt-history.css','utf8');
assert(index.includes('assets/js/assessment-attempt-history.js'));
assert(index.includes('assets/css/assessment-attempt-history.css'));
assert(index.indexOf('assets/js/assessment-attempt-history.js') > index.indexOf('assets/js/assessments-ui.js'));
assert(css.includes('@media(max-width:760px)'), 'History must be usable on mobile.');
assert(serviceSource.includes('.range(offset, offset + pageSize - 1)'), 'History loader must fetch all database pages.');
assert(serviceSource.includes(".order('id', { ascending: false })"), 'Database pagination must have stable tie-break order.');
assert(aiSource.includes("ids.slice(i,i+100)"), 'Optional AI metadata should be fetched in bounded batches.');

const escape=value=>String(value??'').replace(/[&<>'"]/g,c=>({
  '&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'
}[c]));
const assessment=(id,subjectId,title)=>({id,subjectId,title,chapterIds:[],questionIds:['q1'],marks:10,status:'published',
  releaseAt:'2026-12-01T08:00:00Z',deadlineAt:'2026-12-20T08:00:00Z'});
const attempt=(id,studentId,assessmentId,status,startedAt,marks=null)=>({
  id,publicId:id,studentId,assessmentId,status,startedAt,submittedAt:status==='in_progress'?null:startedAt,
  maxMarks:10,marks,finalMarkSource:status==='marked'?'rules':null
});
const data={
  subjects:[{id:'sub-prc',code:'PRC',name:'General Arithmetic',active:true},{id:'sub-caf',code:'CAF',name:'General Science',active:true}],
  assessments:[assessment('ass-prc','sub-prc','Practice 1'),assessment('ass-caf','sub-caf','Test 1')],
  students:[{id:'stu-a',name:'Ali Student',crn:'100001'},{id:'stu-b',name:'Sara Student',crn:'100002'}],
  chapters:[],
  attempts:[
    attempt('attempt-a','stu-a','ass-prc','marked','2026-12-01T09:00:00Z',8),
    attempt('attempt-b','stu-b','ass-caf','submitted','2026-12-04T09:00:00Z'),
    attempt('attempt-c','stu-b','ass-prc','in_progress','2026-12-05T09:00:00Z'),
    attempt('attempt-d','stu-a','ass-prc','review','2026-12-06T09:00:00Z'),
    attempt('attempt-e','stu-b','ass-prc','marked','2026-12-08T09:00:00Z',10)
  ]
};
const context={
  window:null,state:{user:{role:'teacher'}},data,console,render(){},
  renderAssessments:()=>'<div>base assessment page</div>',
  h:escape,fmt:value=>String(value||'').slice(0,10),
  pageHead:()=>'<header>Assessments</header>',
  getStudent:id=>data.students.find(x=>x.id===id),
  getAssessment:id=>data.assessments.find(x=>x.id===id),
  getSubject:id=>data.subjects.find(x=>x.id===id),
  getChapter:id=>data.chapters.find(x=>x.id===id),
  assessmentStatus:()=> 'Open',
  assessmentStatusClass:()=> 'accepted'
};
context.window=context;
vm.createContext(context);
vm.runInContext(source,context);
vm.runInContext(historySource,context);

function history(){const html=context.renderAssessments();const index=html.indexOf('data-assessment-attempt-history');
  assert(index>=0,'History section must be rendered.');
  assert(html.indexOf('Marking queue')<html.indexOf('Assessment Attempt History'),
    'History must appear below Marking Queue.');
  return html.slice(html.lastIndexOf('<section class="section panel assessment-attempt-history-panel"',index));
}
function ids(html){return [...html.matchAll(/openTeacherAttempt\('([^']+)'\)/g)].map(item=>item[1]);}
const original=history();
assert.equal(ids(original).length,5,'All statuses including in-progress must appear.');
for(const id of data.attempts.map(a=>a.id))assert(ids(original).includes(id),id+' must be visible.');
assert(original.includes('8/10 (80%)'));
assert(original.includes('Candidate ID 100001')&&original.includes('Candidate ID 100002'));
assert(original.includes('All student assessment attempts'));
assert(!original.includes('AI-marked student attempts'));
assert(!original.includes('All Student Attempts'));

context.setAssessmentHistoryFilter('studentId','stu-b');
assert.deepEqual(ids(history()),['attempt-e','attempt-c','attempt-b']);
context.clearAssessmentHistoryFilters();
context.setAssessmentHistoryFilter('assessmentId','ass-caf');
assert.deepEqual(ids(history()),['attempt-b']);
context.clearAssessmentHistoryFilters();
context.setAssessmentHistoryFilter('status','in_progress');
assert.deepEqual(ids(history()),['attempt-c']);
context.clearAssessmentHistoryFilters();
context.setAssessmentHistoryFilter('subjectId','sub-caf');
assert.deepEqual(ids(history()),['attempt-b']);
context.clearAssessmentHistoryFilters();
context.setAssessmentHistoryFilter('search','100001');
assert.deepEqual(ids(history()),['attempt-d','attempt-a']);
context.clearAssessmentHistoryFilters();
context.setAssessmentHistoryFilter('fromDate','2026-12-05');
assert.deepEqual(ids(history()),['attempt-e','attempt-d','attempt-c']);
context.setAssessmentHistoryFilter('toDate','2026-12-06');
assert.deepEqual(ids(history()),['attempt-d','attempt-c']);
context.clearAssessmentHistoryFilters();

// Pagination must show ten rows at once without dropping older attempts.
for(let n=0;n<17;n++){
  data.attempts.push(attempt('extra-'+n,'stu-a','ass-prc','marked','2026-11-01T09:00:00Z',n%11));
}
assert.equal(ids(history()).length,10);
assert(history().includes('1 / 3'));
context.setAssessmentHistoryPage(2);
assert.equal(ids(history()).length,10);
context.setAssessmentHistoryPage(3);
assert.equal(ids(history()).length,2);
context.setAssessmentHistoryFilter('studentId','stu-b');
assert.equal(context.state.assessmentUi.history.page,1,'Changing filters resets pagination.');
assert.equal(ids(history()).length,3);

data.attempts.push(attempt('unsafe-attempt','stu-a','ass-prc','marked','2026-12-10T09:00:00Z',4));
data.assessments[0].title='<script>alert(1)</script>';
context.clearAssessmentHistoryFilters();
const safe=history();
assert(safe.includes('&lt;script&gt;alert(1)&lt;/script&gt;'),'Untrusted titles must be escaped.');
assert(!safe.includes('<script>alert(1)</script>'),'History must not render raw HTML from a title.');

context.state.user.role='student';
assert(!context.renderAssessments().includes('data-assessment-attempt-history'),
  'Student portal must not receive the teacher history section.');
console.log('Assessment attempt history: all statuses, seven filters, pagination, XSS escaping, navigation and teacher access passed.');
