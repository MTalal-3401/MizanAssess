'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const index = fs.readFileSync('index.html','utf8');
const app = fs.readFileSync('assets/js/app.js','utf8');
const source = fs.readFileSync('assets/js/navigation-router.js','utf8');
assert.match(index,/assets\/js\/navigation-router\.js/);
assert.match(app,/MAM_ROUTER\?\.afterLogin/);
assert.doesNotMatch(source,/localStorage\.setItem|sessionStorage\.setItem/);
assert.match(source,/persistAnswer\(question,true\)/);
assert.match(source,/getMyProfile\(\)/);
assert.match(source,/beforeunload/);
assert.match(source,/popstate/);

function run(roleName) {
  const calls={events:{},documentEvents:{},confirms:0,toasts:[]};
  const location={pathname:'/',search:'',hash:'#/'+roleName+'/home'};
  const entries=[location.hash];
  let pointer=0;
  const setUrl=url=>{location.hash=url.slice(url.indexOf('#'));};
  const history={
    pushState(_state,_title,url){entries.splice(pointer+1);entries.push(url.slice(url.indexOf('#')));pointer++;setUrl(url);},
    replaceState(_state,_title,url){entries[pointer]=url.slice(url.indexOf('#'));setUrl(url);},
    back(){if(pointer<1)return;pointer--;setUrl(entries[pointer]);calls.events.popstate?.();},
    forward(){if(pointer>=entries.length-1)return;pointer++;setUrl(entries[pointer]);calls.events.popstate?.();}
  };
  const state={user:{role:roleName,studentId:'stu-user-1'},route:'home',
    selectedSubjectId:null,selectedAssessmentId:null,selectedAttemptId:null,
    selectedStudentId:null,exam:null,builder:{},modal:null,currentQuestion:0};
  const data={subjects:[{id:'123'}],students:[{id:'stu-user-1',enrolledSubjectIds:['123']}],
    assessments:[{id:'as-1'}],attempts:[{id:'attempt-1',studentId:'stu-user-1'}],
    teacherAccount:{}};
  const window={
    location,history,confirm(){calls.confirms++;return calls.allowConfirm!==false;},
    addEventListener(name,fn){calls.events[name]=fn;},
    MAM_SUPABASE:{configured:()=>false},
    scrollTo(){},render(){},toast(msg){calls.toasts.push(msg);},
    getAssessment(id){return data.assessments.find(x=>x.id===id);},
    getSubject(id){return data.subjects.find(x=>x.id===id);},
    getStudent(id){return data.students.find(x=>x.id===id);},
    currentStudent(){return data.students[0];},
    nav(route){state.route=route;},
    openSubject(id){state.selectedSubjectId=id;state.route='subject';},
    openStudent(id){state.selectedStudentId=id;state.route='student-detail';},
    newAssessment(){state.route='builder';state.selectedAssessmentId=null;},
    editAssessment(id){state.route='builder';state.selectedAssessmentId=id;},
    async openResult(id){state.selectedAttemptId=id;state.route='result';},
    async openTeacherAttempt(id){state.selectedAttemptId=id;state.route='student-attempt';},
    async startAssessment(){state.route='exam';state.exam={attempt:{id:'exam-1',publicId:'exam-1'},
      assessment:{subjectId:'123'},questions:[{id:'q-1'}]};},
    async beginAssessmentNow(){state.route='exam';state.exam={attempt:{id:'exam-1',publicId:'exam-1'},
      assessment:{subjectId:'123'},questions:[{id:'q-1'}]};},
    async submitSavedAttempt(){state.route='result';},
    async confirmSubmit(){state.route='result';state.exam=null;},
    async exitExam(){state.route='subject';state.selectedSubjectId='123';state.exam=null;},
    async persistAnswer(){return calls.persistOk!==false;},
    logout(){state.user=null;state.route='home';}
  };
  const document={title:'',addEventListener(name,fn){calls.documentEvents[name]=fn;}};
  vm.runInNewContext(source,{window,document,state,data,console}, {filename:'navigation-router.js'});
  return {window,document,state,data,calls,history,location,entries};
}
function settle(){return new Promise(resolve=>setTimeout(resolve,0));}
(async()=>{
  const t=run('teacher');
  assert.equal(t.location.hash,'#/teacher/home');
  assert.deepEqual(JSON.parse(JSON.stringify(t.window.MAM_ROUTER.parseHash('#/teacher/assessments/as-1'))),
    {role:'teacher',route:'builder',id:'as-1'});
  assert.equal(t.window.MAM_ROUTER.parseHash('#/student/../../secret'),null);
  t.window.nav('assessments');
  t.window.editAssessment('as-1');
  assert.equal(t.location.hash,'#/teacher/assessments/as-1');
  t.history.back();await settle();
  assert.equal(t.state.route,'assessments');
  t.history.forward();await settle();
  assert.equal(t.state.route,'builder','Forward must restore the selected assessment');
  t.history.back();await settle();
  assert.equal(t.state.route,'assessments');
  t.window.editAssessment('as-1');
  t.calls.documentEvents.input({target:{closest(){return {};}}});
  t.calls.allowConfirm=false;
  t.history.back();await settle();
  assert.equal(t.state.route,'builder');
  assert.equal(t.location.hash,'#/teacher/assessments/as-1');
  t.calls.allowConfirm=true;
  t.history.back();await settle();
  assert.equal(t.state.route,'assessments');
  t.window.editAssessment('as-1');
  t.calls.documentEvents.input({target:{closest(){return {};}}});
  t.calls.allowConfirm=false;
  t.window.MAM_ROUTER.markSaved();
  t.window.nav('assessments');
  assert.equal(t.state.route,'assessments','saved teacher assessment must not trigger stale dirty-form confirmation');

  const s=run('student');
  s.window.openSubject('123');
  assert.equal(s.location.hash,'#/student/subjects/123');
  s.history.back();await settle();
  assert.equal(s.state.route,'home');
  s.window.openSubject('123');
  await s.window.beginAssessmentNow();
  assert.equal(s.location.hash,'#/student/exam/exam-1');
  s.calls.persistOk=false;
  s.history.back();await settle();
  assert.equal(s.state.route,'exam','failed answer save must keep exam visible');
  assert.equal(s.location.hash,'#/student/exam/exam-1');
  s.calls.persistOk=true;
  s.history.back();await settle();
  assert.equal(s.state.route,'subject','successful save may exit exam');
  assert.equal(s.location.hash,'#/student/subjects/123','address bar must reflect successful exam exit');
  await s.window.logout();
  assert.equal(s.location.hash,'#/login');
  s.history.back();await settle();
  assert.equal(s.state.user,null,'Back after logout must not recreate a session');
  assert.equal(s.location.hash,'#/login','Back after logout must canonicalize the login URL');
  console.log('Phase 1B navigation contract passed: role routes, history, dirty-form guard, exam-save guard, logout.');
})().catch(e=>{console.error(e);process.exitCode=1;});