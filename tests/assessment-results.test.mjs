import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const context={window:{}};
vm.runInNewContext(readFileSync('assets/js/assessment-results.js','utf8'),context);
const result=context.window.MIZAN_RESULTS;
const mcq={id:'q1',type:'MCQ',marks:2},written={id:'q2',type:'Short',marks:5};
const answers=[{questionVersionId:'q1',autoAwardedMarks:2},{questionVersionId:'q2',teacherAwardedMarks:4,aiAwardedMarks:5}];
test('marks and breakdown hidden before examiner publication',()=>{
 assert.equal(result.awarded(mcq,answers[0],{status:'submitted'},'student'),null);
 assert.equal(result.breakdown([mcq,written],answers,{status:'submitted'},'student'),null);
});
test('mixed assessment uses actual deterministic and examiner marks',()=>{
 const s=result.breakdown([mcq,written],answers,{status:'marked'},'student');
 assert.equal(s.marks,6);assert.equal(s.max,7);assert.equal(s.percentage,86);
 assert.equal(result.awarded(written,{aiAwardedMarks:5},{status:'marked'},'student'),null);
 assert.equal(result.awarded(written,{teacherAwardedMarks:6},{status:'marked'},'student'),null);
});
