export type HierarchyRow = {
  attemptAnswerId:number; attemptId:number; assessmentId:number; subjectId:number;
  subjectCode:string; subjectName:string; moduleId:number|null; moduleCode:string; moduleName:string;
  unitId:number|null; unitCode:string; unitName:string; conceptId:number|null; conceptName:string;
  awarded:number; maximum:number; percent:number; markSource:string; provisional:boolean; resultAt:string|null;
};

const num=(v:unknown)=>{const n=Number(v);return Number.isFinite(n)?n:null;};
const pct=(a:number,m:number)=>m>0?Math.round((a/m)*10000)/100:0;

function aggregate(rows:any[], idKey:string, codeKey:string, nameKey:string){
  const groups=new Map<string,any>();
  for(const row of rows){const id=row[idKey];if(id==null)continue;const key=String(id);const g=groups.get(key)||{id,code:String(row[codeKey]||''),name:String(row[nameKey]||''),awarded:0,maximum:0,questions:0};g.awarded+=Number(row.awarded||0);g.maximum+=Number(row.maximum||0);g.questions+=1;groups.set(key,g);}
  return [...groups.values()].map(g=>({...g,weightedAveragePercent:pct(g.awarded,g.maximum)})).sort((a,b)=>b.weightedAveragePercent-a.weightedAveragePercent);
}

export async function buildHierarchicalLearningEvidence(admin:any,studentId:string,requestedSubjectId:number|null){
  const attemptsResult=await admin.from('attempts').select('id, assessment_id, awarded_marks, max_marks, marked_at, ai_marked_at, submitted_at, status, final_mark_source').eq('student_id',studentId).in('status',['review','marked']).not('awarded_marks','is',null).limit(100);
  if(attemptsResult.error)throw attemptsResult.error;const attempts=attemptsResult.data||[];if(!attempts.length)return null;
  const assessmentIds=[...new Set(attempts.map((a:any)=>Number(a.assessment_id)))];
  const assessmentsResult=await admin.from('assessments').select('id, subject_id, title').in('id',assessmentIds);if(assessmentsResult.error)throw assessmentsResult.error;
  const assessments=assessmentsResult.data||[];const assessmentMap=new Map(assessments.map((a:any)=>[Number(a.id),a]));
  const subjectIds=[...new Set(assessments.map((a:any)=>Number(a.subject_id)))];
  const subjectsResult=subjectIds.length?await admin.from('subjects').select('id, code, name').in('id',subjectIds):{data:[],error:null};if(subjectsResult.error)throw subjectsResult.error;
  const subjectMap=new Map((subjectsResult.data||[]).map((s:any)=>[Number(s.id),s]));
  const scopedAttempts=attempts.filter((a:any)=>{const as:any=assessmentMap.get(Number(a.assessment_id));return as&&(requestedSubjectId==null||Number(as.subject_id)===requestedSubjectId);});
  if(!scopedAttempts.length)return null;
  const scopedAttemptIds=scopedAttempts.map((a:any)=>Number(a.id));
  const answersResult=await admin.from('attempt_answers').select('id, attempt_id, question_version_id, auto_awarded_marks').in('attempt_id',scopedAttemptIds);if(answersResult.error)throw answersResult.error;
  const answers=answersResult.data||[];const answerIds=answers.map((a:any)=>Number(a.id));const versionIds=[...new Set(answers.map((a:any)=>Number(a.question_version_id)).filter(Boolean))];
  let rows:HierarchyRow[]=[];
  if(answerIds.length&&versionIds.length){
    const scopedAssessmentIds=[...new Set(scopedAttempts.map((a:any)=>Number(a.assessment_id)))];
    const [{data:versions,error:ve},{data:reviews,error:re},{data:markings,error:me},{data:aq,error:ae}]=await Promise.all([
      admin.from('question_versions').select('id, subject_id, module_id, chapter_id, concept_id, marks').in('id',versionIds),
      admin.from('teacher_reviews').select('attempt_answer_id, final_marks, reviewed_at').in('attempt_answer_id',answerIds).order('reviewed_at',{ascending:false}),
      admin.from('ai_markings').select('attempt_answer_id, awarded_marks, confidence, created_at').in('attempt_answer_id',answerIds).order('created_at',{ascending:false}),
      admin.from('assessment_questions').select('assessment_id, question_version_id, marks_override').in('assessment_id',scopedAssessmentIds).in('question_version_id',versionIds)
    ]);if(ve||re||me||ae)throw(ve||re||me||ae);
    const versionMap=new Map((versions||[]).map((v:any)=>[Number(v.id),v]));const reviewMap=new Map<number,any>();for(const r of reviews||[])if(!reviewMap.has(Number(r.attempt_answer_id)))reviewMap.set(Number(r.attempt_answer_id),r);const markingMap=new Map<number,any>();for(const m of markings||[])if(!markingMap.has(Number(m.attempt_answer_id)))markingMap.set(Number(m.attempt_answer_id),m);const aqMap=new Map((aq||[]).map((x:any)=>[`${Number(x.assessment_id)}:${Number(x.question_version_id)}`,x]));
    const chapterIds=[...new Set((versions||[]).map((v:any)=>Number(v.chapter_id)).filter(Boolean))],conceptIds=[...new Set((versions||[]).map((v:any)=>Number(v.concept_id)).filter(Boolean))],moduleIds=[...new Set((versions||[]).map((v:any)=>Number(v.module_id)).filter(Boolean))];
    const [{data:units},{data:concepts},{data:modules}]=await Promise.all([
      chapterIds.length?admin.from('chapters').select('id, code, name, module_id').in('id',chapterIds):Promise.resolve({data:[]}),
      conceptIds.length?admin.from('concepts').select('id, name, chapter_id').in('id',conceptIds):Promise.resolve({data:[]}),
      moduleIds.length?admin.from('subject_modules').select('id, code, name').in('id',moduleIds):Promise.resolve({data:[]})
    ]);
    const unitMap=new Map((units||[]).map((x:any)=>[Number(x.id),x])),conceptMap=new Map((concepts||[]).map((x:any)=>[Number(x.id),x])),moduleMap=new Map((modules||[]).map((x:any)=>[Number(x.id),x])),attemptMap=new Map(scopedAttempts.map((a:any)=>[Number(a.id),a]));
    rows=answers.map((answer:any)=>{const version:any=versionMap.get(Number(answer.question_version_id)),attempt:any=attemptMap.get(Number(answer.attempt_id));if(!version||!attempt)return null;const as:any=assessmentMap.get(Number(attempt.assessment_id));if(!as)return null;const sub:any=subjectMap.get(Number(as.subject_id));const review:any=reviewMap.get(Number(answer.id)),marking:any=markingMap.get(Number(answer.id));const awarded=num(review?.final_marks)??num(answer.auto_awarded_marks)??num(marking?.awarded_marks);if(awarded==null)return null;const override:any=aqMap.get(`${Number(attempt.assessment_id)}:${Number(version.id)}`);const maximum=num(override?.marks_override)??num(version.marks);if(maximum==null||maximum<=0)return null;const unit:any=unitMap.get(Number(version.chapter_id)),concept:any=conceptMap.get(Number(version.concept_id)),module:any=moduleMap.get(Number(version.module_id));return{attemptAnswerId:Number(answer.id),attemptId:Number(answer.attempt_id),assessmentId:Number(attempt.assessment_id),subjectId:Number(as.subject_id),subjectCode:sub?.code||'',subjectName:sub?.name||'',moduleId:module?.id||null,moduleCode:module?.code||'',moduleName:module?.name||'',unitId:unit?.id||null,unitCode:unit?.code||'',unitName:unit?.name||'',conceptId:concept?.id||null,conceptName:concept?.name||'',awarded,maximum,percent:pct(awarded,maximum),markSource:review?'teacher':(answer.auto_awarded_marks!=null?'automatic':'ai'),provisional:attempt.status==='review',resultAt:attempt.marked_at||attempt.ai_marked_at||attempt.submitted_at||null};}).filter(Boolean) as HierarchyRow[];
  }
  const assessmentRows=scopedAttempts.map((a:any)=>{const as:any=assessmentMap.get(Number(a.assessment_id));const sub:any=as?subjectMap.get(Number(as.subject_id)):null;const awarded=num(a.awarded_marks),maximum=num(a.max_marks);if(!as||awarded==null||maximum==null||maximum<=0)return null;return{attemptId:Number(a.id),assessmentId:Number(a.assessment_id),assessmentTitle:as.title,subjectId:Number(as.subject_id),subjectCode:sub?.code||'',subjectName:sub?.name||'',awardedMarks:awarded,maximumMarks:maximum,percent:pct(awarded,maximum),status:a.status,provisional:a.status==='review',finalMarkSource:a.final_mark_source||null,resultAt:a.marked_at||a.ai_marked_at||a.submitted_at||null};}).filter(Boolean) as any[];
  const totalAwarded=assessmentRows.reduce((s,r)=>s+r.awardedMarks,0),totalMaximum=assessmentRows.reduce((s,r)=>s+r.maximumMarks,0);
  const subjectRows=(rows.length?rows:assessmentRows.map((r:any)=>({...r,awarded:r.awardedMarks,maximum:r.maximumMarks,questions:1})));const subjects=aggregate(subjectRows,'subjectId','subjectCode','subjectName');
  const modules=aggregate(rows,'moduleId','moduleCode','moduleName'),units=aggregate(rows,'unitId','unitCode','unitName'),concepts=aggregate(rows,'conceptId','conceptName','conceptName');
  return{scope:requestedSubjectId==null?'overall':'subject',subjectId:requestedSubjectId,assessmentCount:assessmentRows.length,provisionalCount:assessmentRows.filter(r=>r.provisional).length,weightedAveragePercent:pct(totalAwarded,totalMaximum),subjects,modules,units,concepts,strongestConcepts:[...concepts].sort((a,b)=>b.weightedAveragePercent-a.weightedAveragePercent).slice(0,5),priorityConcepts:[...concepts].sort((a,b)=>a.weightedAveragePercent-b.weightedAveragePercent).slice(0,5),strongestUnits:[...units].sort((a,b)=>b.weightedAveragePercent-a.weightedAveragePercent).slice(0,5),priorityUnits:[...units].sort((a,b)=>a.weightedAveragePercent-b.weightedAveragePercent).slice(0,5),questionEvidenceCount:rows.length,recentAttempts:[...assessmentRows].sort((a,b)=>String(a.resultAt||'').localeCompare(String(b.resultAt||''))).slice(-8),sourceRows:rows.map(r=>({attemptAnswerId:r.attemptAnswerId,attemptId:r.attemptId,assessmentId:r.assessmentId,subjectId:r.subjectId,moduleId:r.moduleId,unitId:r.unitId,conceptId:r.conceptId,awarded:r.awarded,maximum:r.maximum,markSource:r.markSource,provisional:r.provisional,resultAt:r.resultAt}))};
}
