'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const code=fs.readFileSync('assets/js/student-solution-release-ui.js','utf8');
const h=x=>String(x??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const context={
  window:{},
  renderStoredAnswer:()=>'<article class="stored-question"><p>Student response</p></article>',
  renderAttemptDetail:()=>'<section>AI performance feedback · Your assessment feedback · AI recommendation</section>',
  h,Date,console
};
vm.createContext(context);
vm.runInContext(code,context,{filename:'student-solution-release-ui.js'});
const future=new Date(Date.now()+86400000).toISOString();
const past=new Date(Date.now()-86400000).toISOString();
const question={id:'q1',type:'MCQ',marks:1,options:[{key:'A',text:'Wrong classification'},{key:'B',text:'Correct accounting treatment'}],
 solution:{correctOption:'B',markingScheme:'An event is a transaction when it changes financial position.',suggestedAnswer:''}};
const wrong={questionVersionId:'q1',selectedOption:'A',autoAwardedMarks:0};
const payload=(releaseAt,ans=wrong,status='marked')=>({attempt:{status,submittedAt:past,finalMarkSource:'rules'},assessment:{solutionReleaseAt:releaseAt},answers:[ans]});
const view=(p,q=question,role='student')=>context.renderStoredAnswer(p,q,0,role,false);
const hidden=view(payload(future));
assert.match(hidden,/Incorrect answer/);
assert.match(hidden,/scheduled solution-release/);
assert.doesNotMatch(hidden,/Correct option:/);
assert.doesNotMatch(hidden,/Correct accounting treatment/);
assert.doesNotMatch(hidden,/An event is a transaction/);
const released=view(payload(past));
assert.match(released,/Correct option:<\/strong> B/);
assert.match(released,/Correct accounting treatment/);
assert.match(released,/An event is a transaction/);
const right=view(payload(past,{...wrong,selectedOption:'B',autoAwardedMarks:1}));
assert.doesNotMatch(right,/student-correction-guidance/);
const teacher=view(payload(past),question,'teacher');
assert.doesNotMatch(teacher,/student-correction-guidance/);
const early=view(payload(past,wrong,'in_progress'));
assert.doesNotMatch(early,/student-correction-guidance/);
const absent=view(payload(past,{...wrong,autoAwardedMarks:null}));
assert.doesNotMatch(absent,/student-correction-guidance/);
const unsafe={...question,options:[{key:'B',text:'<img src=x onerror=alert(1)>'}],solution:{...question.solution,markingScheme:'<script>alert(1)</script>'}};
const safe=view(payload(past),unsafe);
assert.doesNotMatch(safe,/<img |<script>/);
assert.match(safe,/&lt;script&gt;/);
const written={id:'q1',type:'Short',marks:4};
const feedback=view(payload(past,{questionVersionId:'q1',aiAwardedMarks:2,aiImprovements:['Confused cash and accrual accounting','<img src=x>']},'marked'),written);
assert.match(feedback,/Where marks were lost/);
assert.match(feedback,/Confused cash and accrual accounting/);
assert.match(feedback,/&lt;img src=x&gt;/);
const noError=view(payload(past,{questionVersionId:'q1',aiAwardedMarks:4},'marked'),written);
assert.doesNotMatch(noError,/student-correction-guidance/);

const ruleReport=context.renderAttemptDetail(payload(past),'student');
assert.match(ruleReport,/Automatic MCQ results/);
assert.match(ruleReport,/Review incorrect answers below/);
assert.doesNotMatch(ruleReport,/AI performance feedback/);
const aiReport=context.renderAttemptDetail({...payload(past),attempt:{...payload(past).attempt,finalMarkSource:'ai'}},'student');
assert.match(aiReport,/AI performance feedback/);
console.log('Student mistake/correction checks passed: timing, MCQ rule marks, released answers, AI feedback, XSS, no early solution exposure.');
