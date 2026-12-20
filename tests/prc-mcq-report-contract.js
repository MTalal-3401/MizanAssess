const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const root=path.resolve(__dirname,"..");
const read=(file)=>fs.readFileSync(path.join(root,file),"utf8");
const index=read("index.html");
const ui=read("assets/js/prc-mcq-report.js");
const edge=read("supabase/functions/generate-ai-summary/index.ts");
const helper=read("supabase/functions/_shared/mcq-report.ts");
const sql=read("supabase/migrations/20261103135800_prc_mcq_ai_attempt_reports.sql");
assert(index.includes("assets/js/prc-mcq-report.js")&&index.includes("assets/css/prc-mcq-report.css"));
assert(index.indexOf("assets/js/prc-mcq-report.js")>index.indexOf("assets/js/student-ai-marking-cta-hotfix.js"));
assert(edge.includes("generateMcqPerformanceReport")&&edge.includes("body?.attemptPublicId"));
assert(helper.includes('attempt.final_mark_source!=="rules"'),"Only system-scored attempts are eligible.");
assert(helper.includes('attempt.student_id!==callerId'),"Ownership must be enforced server side.");
assert(helper.includes('attempt_performance_reports'),"Reports must be persisted per attempt.");
assert(helper.includes('store:false'),"AI responses must not be stored at provider.");
assert(!helper.includes("question_version_solutions"),"Do not fetch unreleased correct MCQ options.");
assert(!helper.includes("correct_option"),"Do not fetch unreleased correct MCQ options.");
assert(!helper.includes('update("attempts")'),"Generating reports must never update marks.");
assert(sql.includes("enable row level security")&&sql.includes("grant select"));
assert(sql.includes("private.is_staff()")&&sql.includes("auth.uid()"));
const fake={
  attempt:{publicId:"11111111-1111-4111-8111-111111111111",status:"marked",finalMarkSource:"rules",marks:6,maxMarks:10},
  assessment:{title:"PRC 1 Test"},
  questions:[{type:"MCQ"},{type:"MCQ"}]
};
const scope={window:{renderAttemptResult:()=>"<p>AI performance feedback · AI recommendation</p>",
  renderTeacherAttempt:()=>"<article>Teacher attempt detail</article>"},
  state:{attemptDetail:fake},toast:()=>{},render:()=>{},console};
const invocations=[];
scope.window.supabaseClient={functions:{invoke:async(name,args)=>{
  invocations.push({name,args});
  return {data:{reportType:"mcq_performance",cached:false,content:{
    summary:"6/10 scored by the system. Revisit one topic.",
    strengths:["Ledger"],improvements:["Trial balance"],next_steps:["Practise similar questions."]
  }},error:null};
}}};
vm.createContext(scope);vm.runInContext(ui,scope);
(async()=>{
  const teacherInitial=scope.window.renderTeacherAttempt();
  assert(teacherInitial.includes("data-teacher-mcq-ai-cta"),"Teacher must see the PRC AI report request button.");
  assert(teacherInitial.includes("Generate AI report for student"),"Teacher action must be discoverable on the individual attempt.");
  assert(teacherInitial.includes("Teacher attempt detail"),"Existing teacher marking review must remain.");
  const initial=scope.window.renderAttemptResult();
  assert(initial.includes("data-mcq-ai-cta"),"Rule-marked PRC student must see AI report button.");
  assert(initial.includes("Generate AI performance report"));
  assert(!initial.includes("onclick='runAiAttemptMarking()'"),"MCQ must not trigger the marking endpoint.");
  assert(!initial.includes("AI performance feedback"),"Generic advice must not claim to be AI generated.");
  await scope.window.runMcqPerformanceReport();
  assert.equal(invocations.length,1);
  assert.equal(invocations[0].name,"generate-ai-summary");
  assert.equal(invocations[0].args.body.attemptPublicId,fake.attempt.publicId);
  assert.equal(fake.attempt.marks,6,"AI narrative must not modify system score.");
  const teacherDisplay=scope.window.renderTeacherAttempt();
  assert(teacherDisplay.includes("data-teacher-mcq-ai-report")&&teacherDisplay.includes("Trial balance"),
    "Teacher must see the same generated AI report for the selected student attempt.");
  const displayed=scope.window.renderAttemptResult();
  assert(displayed.includes("data-mcq-ai-report")&&displayed.includes("Trial balance"));
  scope.state.attemptDetail={...fake,attempt:{...fake.attempt,status:"submitted",finalMarkSource:null,marks:null}};
  assert(!scope.window.renderAttemptResult().includes("data-mcq-ai-cta"));
  assert(!scope.window.renderTeacherAttempt().includes("data-teacher-mcq-ai-cta"),"Ineligible attempts must not expose the teacher MCQ report action.");
  scope.state.attemptDetail={...fake,questions:[{type:"Short"}]};
  assert(!scope.window.renderAttemptResult().includes("data-mcq-ai-cta"));
  scope.state.attemptDetail={...fake,attempt:{...fake.attempt,publicId:"22222222-2222-4222-8222-222222222222"}};
  assert(!scope.window.renderAttemptResult().includes("data-mcq-ai-report"),"Reports must be scoped to the selected attempt.");
  console.log("PRC MCQ AI performance report contract passed.");
})().catch(error=>{console.error(error);process.exitCode=1;});
