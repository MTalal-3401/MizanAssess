/* MizanAssess assessment management redesign. */
(function(){
  'use strict';

  const baseRenderAssessments = typeof renderAssessments === 'function' ? renderAssessments : null;
  if(!baseRenderAssessments) return;

  const stateKey='assessmentUi';
  state[stateKey]=state[stateKey]||{tab:'live',search:'',subjectId:'',page:1};

  function esc(v){return typeof h==='function'?h(v):String(v??'')}
  function statusOf(a){return typeof assessmentStatus==='function'?assessmentStatus(a):''}
  function isCompleted(a){return ['Closed','Solutions available'].includes(statusOf(a));}
  function classify(a){
    if(a.status==='archived')return'archived';
    if(a.status==='draft')return'drafts';
    const s=statusOf(a);
    if(s==='Open')return'live';
    if(['Upcoming','Not announced'].includes(s))return'upcoming';
    if(isCompleted(a))return'completed';
    return'live';
  }
  function tabButton(key,label,count){return `<button class="assessment-tab ${state[stateKey].tab===key?'active':''}" onclick="state.${stateKey}.tab='${key}';state.${stateKey}.page=1;render()">${esc(label)} <span>${count}</span></button>`;}
  function metric(label,value,caption,tone,icon){return `<div class="assessment-metric"><div class="assessment-metric-icon ${tone}">${icon}</div><div><span>${esc(label)}</span><strong>${value}</strong><small>${esc(caption)}</small></div></div>`;}
  function unitText(a){return (a.chapterIds||[]).map(id=>{const c=getChapter(id);return c?`U${c.number}`:''}).filter(Boolean).join(', ')||'—';}
  function assessmentRow(a){
    const subject=getSubject(a.subjectId); const st=statusOf(a); const windowText=`${fmt(a.releaseAt)} – ${fmt(a.deadlineAt)}`;
    return `<tr><td><div class="assessment-title-cell"><span class="assessment-row-icon">🗒️</span><div><strong>${esc(a.title)}</strong><small>${esc(subject?.code||'')} · ${esc((a.chapterIds||[]).map(id=>getChapter(id)?.name).filter(Boolean)[0]||'Assessment')}</small></div></div></td><td>${esc(subject?`${subject.code} — ${subject.name}`:'—')}</td><td>${esc(unitText(a))}</td><td>${(a.questionIds||[]).length}</td><td>${esc(a.marks)}</td><td><small>${esc(windowText)}</small></td><td><span class="status ${assessmentStatusClass(a)}">${esc(st)}</span></td><td><div class="assessment-actions"><button class="btn small preview-btn" onclick="event.stopPropagation();previewAssessment('${a.id}')">Preview</button><button class="btn small" onclick="event.stopPropagation();editAssessment('${a.id}')">Edit</button></div></td></tr>`;
  }
  function queueRow(attempt){
    const assessment=getAssessment(attempt.assessmentId), student=getStudent(attempt.studentId), subject=getSubject(assessment?.subjectId||attempt.subjectId);
    const aiReview=String(attempt.status||'').toLowerCase()==='review';
    const hasAiReport=Boolean(attempt.aiMarkedAt||attempt.aiReport);
    const aiAction=!hasAiReport&&!aiReview?`<button class="btn small gold" onclick="generateTeacherAiMarking('${attempt.id}')">Generate AI report</button>`:'';
    return `<tr><td><strong>${esc(assessment?.title||attempt.assessmentTitle||'Assessment')}</strong><small>${esc(subject?.code||'')}</small></td><td><strong>${esc(student?.name||'Student')}</strong><small>Candidate ID ${esc(student?.crn||'—')}</small></td><td><span class="queue-type ${aiReview?'ai':''}">${aiReview?'AI report (low confidence)':'Written attempt'}</span></td><td>${esc(fmt(attempt.submittedAt))}</td><td><span class="status pending">${aiReview?'AI review required':'Waiting for review'}</span></td><td><div class="assessment-actions">${aiAction}<button class="btn small" onclick="openTeacherAttempt('${attempt.id}')">${aiReview||hasAiReport?'Review AI report':'Review manually'}</button></div></td></tr>`;
  }

  window.generateTeacherAiMarking=async function generateTeacherAiMarking(attemptId){
    if(state.aiMarking)return;
    state.aiMarking=true;
    try{
      state.selectedAttemptId=attemptId;
      state.attemptDetail=await window.MAM_SUPABASE.getAssessmentAttempt(attemptId);
      const attempt=state.attemptDetail?.attempt;
      if(!attempt||String(attempt.status||'').toLowerCase()!=='submitted')throw new Error('This attempt is no longer awaiting AI marking.');
      const written=(state.attemptDetail.questions||[]).filter(question=>String(question.type||'').toUpperCase()!=='MCQ');
      if(!written.length)throw new Error('This attempt has no written answers for AI marking.');
      const result=await window.MAM_SUPABASE.requestAiAttemptMarking(attempt.publicId);
      await refreshAssessmentData();
      state.attemptDetail=result.payload;
      state.selectedAttemptId=result.payload.attempt.id;
      state.route='student-attempt';
      toast(result.cleanupWarning||'AI marking report generated for teacher review.');
      render();scrollTo(0,0);
    }catch(error){
      toast(error?.message||'AI marking report could not be generated.');
      render();
    }finally{state.aiMarking=false;}
  };

  renderAssessments=function renderAssessmentsRedesigned(){
    const ui=state[stateKey]; const assessments=data.assessments||[]; const counts={live:0,drafts:0,completed:0,upcoming:0,archived:0};
    assessments.forEach(a=>{const c=classify(a);counts[c]=(counts[c]||0)+1});
    const subjectOptions=data.subjects.filter(s=>s.active!==false).map(s=>`<option value="${s.id}" ${ui.subjectId===s.id?'selected':''}>${esc(s.code)} — ${esc(s.name)}</option>`).join('');
    const term=(ui.search||'').toLowerCase(); let filtered=assessments.filter(a=>classify(a)===ui.tab); if(ui.subjectId)filtered=filtered.filter(a=>a.subjectId===ui.subjectId); if(term)filtered=filtered.filter(a=>`${a.title} ${getSubject(a.subjectId)?.code||''} ${getSubject(a.subjectId)?.name||''}`.toLowerCase().includes(term));
    const pageSize=8,totalPages=Math.max(1,Math.ceil(filtered.length/pageSize));ui.page=Math.min(ui.page,totalPages);const start=(ui.page-1)*pageSize,pageRows=filtered.slice(start,start+pageSize);
    const markingQueue=(data.attempts||[]).filter(attempt=>['submitted','review'].includes(String(attempt.status||'').toLowerCase())).sort((a,b)=>new Date(a.submittedAt||0)-new Date(b.submittedAt||0));
    return `${pageHead('Assessment management','Assessments','Create scheduled assessments, assign enrolled students and publish a secure attempt window.',`<button class="btn primary" onclick="newAssessment()">＋ Create assessment</button><a class="btn" href="/ocr-lab.html" target="_blank" rel="noopener noreferrer">Handwriting OCR Lab</a>`)}<section class="assessment-metrics">${metric('Live assessments',counts.live,'Currently active','green','🗒️')}${metric('Drafts',counts.drafts,'Not yet published','blue','📄')}${metric('Completed',counts.completed,'Closed assessments','purple','✓')}${metric('Upcoming',counts.upcoming,'Scheduled','orange','◷')}${metric('Total assessments',assessments.length,'All time','red','▥')}</section><section class="panel assessments-database-panel"><div class="assessment-toolbar-top"><div class="assessment-tabs">${tabButton('live','Live',counts.live)}${tabButton('drafts','Drafts',counts.drafts)}${tabButton('upcoming','Upcoming',counts.upcoming)}${tabButton('completed','Completed',counts.completed)}${tabButton('archived','Archived',counts.archived)}</div><div class="assessment-tools"><input placeholder="Search assessments by title or subject..." value="${esc(ui.search)}" oninput="state.${stateKey}.search=this.value;state.${stateKey}.page=1;render()"><select onchange="state.${stateKey}.subjectId=this.value;state.${stateKey}.page=1;render()"><option value="">All subjects</option>${subjectOptions}</select></div></div><div class="table-wrap"><table class="data-table assessment-table"><thead><tr><th>Assessment</th><th>Subject</th><th>Units</th><th>Questions</th><th>Total marks</th><th>Attempt window</th><th>Status</th><th>Actions</th></tr></thead><tbody>${pageRows.map(assessmentRow).join('')||`<tr><td colspan="8"><div class="empty">No ${esc(ui.tab)} assessments.</div></td></tr>`}</tbody></table></div><div class="assessment-pagination"><span>Showing ${filtered.length?start+1:0} to ${Math.min(start+pageSize,filtered.length)} of ${filtered.length}</span><div><button class="btn small" ${ui.page<=1?'disabled':''} onclick="state.${stateKey}.page=Math.max(1,state.${stateKey}.page-1);render()">‹</button><span class="page-pill">${ui.page}</span><button class="btn small" ${ui.page>=totalPages?'disabled':''} onclick="state.${stateKey}.page=Math.min(${totalPages},state.${stateKey}.page+1);render()">›</button></div></div></section><section class="section panel marking-queue-panel"><div class="section-head"><div><h2>Marking queue</h2><p>Submitted written attempts can be marked manually or sent to AI for a provisional marking report. AI reports remain subject to teacher review before the final result is published.</p></div><span>${markingQueue.length} waiting</span></div><div class="table-wrap"><table class="data-table marking-queue-table"><thead><tr><th>Assessment</th><th>Student</th><th>Type</th><th>Submitted on</th><th>Status</th><th>Actions</th></tr></thead><tbody>${markingQueue.map(queueRow).join('')||'<tr><td colspan="6"><div class="empty">No attempts are waiting for marking.</div></td></tr>'}</tbody></table></div></section>`;
  };
})();
