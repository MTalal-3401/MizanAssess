/* Score presentation only. The database remains authoritative for marking. */
(function(root){
  'use strict';
  function awarded(question,answer,attempt,viewer) {
    if(viewer!=='teacher' && attempt.status!=='marked') return null;
    const value=question.type==='MCQ'?answer?.autoAwardedMarks:answer?.teacherAwardedMarks;
    if(value==null)return null;
    const n=Number(value);
    return Number.isFinite(n)&&n>=0&&n<=Number(question.marks)?n:null;
  }
  function breakdown(questions,answers,attempt,viewer) {
    if(viewer!=='teacher'&&attempt.status!=='marked')return null;
    const marks=questions.reduce((total,question)=>total+(awarded(question,answers.find(answer=>answer.questionVersionId===question.id),attempt,viewer)??0),0);
    const max=questions.reduce((total,question)=>total+Number(question.marks||0),0);
    return {marks,max,percentage:max?Math.round(marks/max*100):0};
  }
  root.MIZAN_RESULTS=Object.freeze({awarded,breakdown});
})(window);
