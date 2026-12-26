/* Teacher assessment preview: student-like, read-only, no attempt creation. */
(function(){
  'use strict';
  const baseRenderRoute=typeof renderRoute==='function'?renderRoute:null;
  if(!baseRenderRoute)return;

  const esc=(value='')=>String(value).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const isTeacher=()=>state.user&&state.user.role!=='student';
  const totalMarks=questions=>(questions||[]).reduce((sum,q)=>sum+Number(q.marks||0),0);
  const unitText=assessment=>(assessment?.chapterIds||[]).map(id=>getChapter(id)).filter(Boolean).map(unit=>`Unit ${unit.number} · ${unit.name}`).join(' · ');

  function savedPreview(id){
    const assessment=getAssessment(id);
    if(!assessment)return null;
    return {assessment,questions:(assessment.questionIds||[]).map(getQuestion).filter(Boolean),source:'saved'};
  }

  function builderPreview(){
    if(!state.builder)return null;
    const questions=[...(state.builder.selected||[])].map(getQuestion).filter(Boolean);
    const assessment={
      id:'builder-preview',
      title:state.builder.title||'Untitled assessment',
      subjectId:state.builder.subjectId,
      chapterIds:[...(state.builder.chapterIds||[])],
      instructions:state.builder.instructions||'',
      durationMinutes:Number(state.builder.duration||60),
      duration:Number(state.builder.duration||60),
      marks:totalMarks(questions),
      questionIds:questions.map(q=>q.id),
      announcementAt:state.builder.announcementAt||null,
      releaseAt:state.builder.releaseAt||null,
      deadlineAt:state.builder.deadlineAt||null,
      solutionReleaseAt:state.builder.solutionReleaseAt||null,
      status:state.builder.status||'draft',
      shuffleQuestions:Boolean(state.builder.shuffleQuestions),
      shuffleOptions:Boolean(state.builder.shuffleOptions)
    };
    return {assessment,questions,source:'builder'};
  }

  function open(payload,returnRoute){
    if(!isTeacher()||!payload)return;
    if(!payload.questions.length){if(typeof toast==='function')toast('Add at least one question before previewing the paper.');return;}
    state.teacherAssessmentPreview={...payload,index:0,stage:'instructions',returnRoute:returnRoute||'assessments'};
    state.route='teacher-assessment-preview';
    render();
  }

  window.previewAssessment=function(id){open(savedPreview(id),'assessments');};
  window.previewBuilderAssessment=function(){open(builderPreview(),'assessment-builder');};
  window.exitTeacherAssessmentPreview=function(){const back=state.teacherAssessmentPreview?.returnRoute||'assessments';state.teacherAssessmentPreview=null;state.route=back;render();};
  window.beginTeacherAssessmentPaperPreview=function(){if(!state.teacherAssessmentPreview)return;state.teacherAssessmentPreview.stage='paper';state.teacherAssessmentPreview.index=0;render();};
  window.goTeacherPreviewQuestion=function(index){const preview=state.teacherAssessmentPreview;if(!preview)return;preview.index=Math.max(0,Math.min(Number(index)||0,preview.questions.length-1));render();};

  function questionCard(q,index,total){
    const unit=getChapter(q.chapterId);
    let answerArea='';
    if(q.type==='MCQ'){
      answerArea=`<div class="options assessment-options teacher-preview-options">${(q.options||[]).map(option=>`<button class="option" type="button" disabled><span class="assessment-radio"></span><strong>${esc(option.key)}.</strong><span>${esc(option.text)}</span></button>`).join('')}</div>`;
    }else{
      answerArea=`<div class="answer-box assessment-answer-box teacher-preview-answer"><textarea disabled placeholder="Student answer area"></textarea></div><div class="upload-zone answer-upload teacher-preview-upload"><strong>Upload handwritten answer pages</strong><p>Student upload area shown here in preview mode.</p></div>`;
    }
    return `<article class="question-card assessment-question-card teacher-preview-question"><div class="section-head"><div><span class="eyebrow">Question ${index+1}</span><h2>${esc(q.title||`Question ${index+1}`)}</h2></div><span class="assessment-marks-pill">${esc(q.marks)} mark${Number(q.marks)===1?'':'s'}</span></div><div class="assessment-question-meta"><span>${esc(getSubject(q.subjectId)?.code||'')}</span><span>${unit?`Unit ${esc(unit.number)} · ${esc(unit.name)}`:'Assessment question'}</span><span>${esc(q.type||'Question')}</span></div>${q.scenario?`<div class="scenario"><strong>Scenario</strong><p>${esc(q.scenario)}</p></div>`:''}<div class="assessment-question-text">${esc(q.text||'')}</div>${q.requirements?.length?`<ol class="assessment-requirements">${q.requirements.map(r=>`<li>${esc(r.text)} ${r.marks!=null?`<strong>(${esc(r.marks)})</strong>`:''}</li>`).join('')}</ol>`:''}${answerArea}<small class="assessment-save-state teacher-preview-save-state">Preview only — no answer is saved.</small></article>`;
  }

  function instructions(preview){
    const a=preview.assessment,s=getSubject(a.subjectId),count=preview.questions.length,marks=Number(a.marks||totalMarks(preview.questions));
    return `<div class="teacher-preview-page"><div class="teacher-preview-toolbar"><div><span class="teacher-preview-badge">Teacher preview</span><strong>Student view verification</strong><small>This assessment is not being attempted and remains invisible according to its publication schedule.</small></div><button class="btn" onclick="exitTeacherAssessmentPreview()">← Exit preview</button></div><section class="panel teacher-preview-start"><div class="assessment-start-heading"><div><span class="eyebrow">${esc(s?.code||'Assessment')}</span><h1>${esc(a.title||'Assessment')}</h1><p>${esc(unitText(a)||'Assessment')}</p></div><div class="assessment-start-icon">▤</div></div><div class="assessment-start-stats"><div><strong>${count}</strong><span>Questions</span></div><div><strong>${esc(a.durationMinutes||a.duration||'—')}</strong><span>Minutes</span></div><div><strong>${marks||'—'}</strong><span>Marks</span></div></div><section class="assessment-instructions-card"><h3>Instructions</h3>${a.instructions?`<p>${esc(a.instructions)}</p>`:''}<ol><li>Read each question carefully before answering.</li><li>Answers are saved automatically while a student works.</li><li>Students can move between questions before final submission.</li><li>The timer begins only when the student starts the assessment.</li></ol></section><div class="teacher-preview-note"><strong>Preview safety</strong><span>No student assignment, attempt, timer, autosave, submission or examiner marking is triggered by this preview.</span></div>${a.shuffleQuestions||a.shuffleOptions?'<div class="teacher-preview-shuffle-note">Shuffle settings are enabled. This preview shows the stored paper order for verification; individual students may receive a different question or option order.</div>':''}<div class="teacher-preview-start-actions"><button class="btn" onclick="exitTeacherAssessmentPreview()">Back</button><button class="btn primary" onclick="beginTeacherAssessmentPaperPreview()">View paper as student →</button></div></section></div>`;
  }

  function paper(preview){
    const a=preview.assessment,s=getSubject(a.subjectId),qs=preview.questions,index=preview.index||0,q=qs[index],progress=Math.round(((index+1)/qs.length)*100);
    return `<div class="exam-shell assessment-exam-shell teacher-preview-exam"><header class="exam-top assessment-exam-top"><div class="exam-top-inner"><div class="assessment-exam-title"><div class="brand-mark">M</div><div><strong>${esc(s?.code||'')} — ${esc(a.title)}</strong><span>${esc(unitText(a)||'Assessment')}</span></div></div><div class="teacher-preview-live-badge">TEACHER PREVIEW</div><div class="assessment-timer-box"><span>Student time limit</span><strong>${esc(a.durationMinutes||a.duration||'—')} minutes</strong></div><button class="btn small" onclick="exitTeacherAssessmentPreview()">Exit preview</button></div></header><main class="exam-main assessment-exam-main"><div class="teacher-preview-paper-note">You are viewing the paper exactly for verification purposes. Nothing entered here is recorded and students cannot see unpublished content through this screen.</div><div class="assessment-progress-wrap"><div class="assessment-progress-line"><span style="width:${progress}%"></span></div><small>Question ${index+1} of ${qs.length}</small><strong>${progress}%</strong></div><div class="assessment-question-layout"><section class="assessment-question-stage">${questionCard(q,index,qs.length)}<div class="bottom-actions assessment-bottom-actions"><button class="btn" ${index===0?'disabled':''} onclick="goTeacherPreviewQuestion(${index-1})">← Previous</button><button class="btn primary" ${index===qs.length-1?'disabled':''} onclick="goTeacherPreviewQuestion(${index+1})">Next →</button></div></section><aside class="question-nav assessment-question-nav"><div class="section-head"><div><span class="eyebrow">Navigator</span><h3>Questions</h3></div><strong>${index+1}/${qs.length}</strong></div><div class="qnums">${qs.map((_,i)=>`<button class="${i===index?'active':''}" onclick="goTeacherPreviewQuestion(${i})">${i+1}</button>`).join('')}</div><div class="teacher-preview-side-note"><strong>Read-only preview</strong><span>Use the navigator to inspect every question before publishing.</span></div><button class="btn teacher-preview-instructions-btn" onclick="state.teacherAssessmentPreview.stage='instructions';render()">View instructions</button></aside></div></main></div>`;
  }

  function renderPreview(){
    const preview=state.teacherAssessmentPreview;
    if(!isTeacher()||!preview)return '<div class="empty">Teacher preview is unavailable.</div>';
    return preview.stage==='paper'?paper(preview):instructions(preview);
  }

  renderRoute=function renderRouteWithTeacherAssessmentPreview(){
    if(state.route==='teacher-assessment-preview')return renderPreview();
    return baseRenderRoute();
  };
})();
