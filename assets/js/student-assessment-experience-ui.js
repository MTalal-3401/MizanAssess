/* Student assessment experience redesign. Keeps existing persistence, timing and marking logic. */
(function () {
  'use strict';

  const baseStartAssessment = window.startAssessment;
  const baseRenderExam = window.renderExam;
  const baseRenderQuestion = window.renderQuestion;
  const baseRenderModal = window.renderModal;
  const baseRenderAttemptResult = window.renderAttemptResult;
  if (typeof baseStartAssessment !== 'function' || typeof baseRenderExam !== 'function' || typeof baseRenderModal !== 'function') return;

  const esc = (value = '') => String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));

  function totalMarks(questions) {
    return (questions || []).reduce((sum, q) => sum + Number(q.marks || 0), 0);
  }

  function answeredCount(questions) {
    return (questions || []).filter(q => hasQuestionAnswer(q)).length;
  }

  function unitText(assessment) {
    const names = (assessment?.chapterIds || []).map(id => getChapter(id)?.name).filter(Boolean);
    return names.join(' · ');
  }

  window.startAssessment = function startAssessmentWithInstructions(id) {
    const assessment = getAssessment(id);
    if (!assessment || assessmentStatus(assessment) !== 'Open') return baseStartAssessment(id);
    state.pendingAssessmentStartId = id;
    state.modal = 'assessment-start';
    render();
  };

  window.beginAssessmentNow = async function beginAssessmentNow() {
    const id = state.pendingAssessmentStartId;
    state.pendingAssessmentStartId = null;
    state.modal = null;
    if (!id) return;
    await baseStartAssessment(id);
  };

  window.renderModal = function renderAssessmentExperienceModal() {
    if (state.modal === 'assessment-start') {
      const a = getAssessment(state.pendingAssessmentStartId);
      if (!a) return baseRenderModal();
      const subject = getSubject(a.subjectId);
      const qCount = Number(a.questionCount || a.questionIds?.length || 0);
      const marks = Number(a.marks || a.totalMarks || 0);
      return `<div class="modal-backdrop assessment-start-backdrop"><div class="modal assessment-start-modal">
        <button class="assessment-modal-close" type="button" onclick="state.pendingAssessmentStartId=null;state.modal=null;render()" aria-label="Close">×</button>
        <div class="assessment-start-heading">
          <div><span class="eyebrow">${esc(subject?.code || 'Assessment')}</span><h2>${esc(a.title)}</h2><p>${esc(unitText(a) || 'Scheduled assessment')}</p></div>
          <div class="assessment-start-icon">▤</div>
        </div>
        <div class="assessment-start-stats">
          <div><strong>${qCount || '—'}</strong><span>Questions</span></div>
          <div><strong>${esc(a.durationMinutes || a.duration || '—')}</strong><span>Minutes</span></div>
          <div><strong>${marks || '—'}</strong><span>Marks</span></div>
        </div>
        <section class="assessment-instructions-card"><h3>Instructions</h3>
          ${a.instructions ? `<p>${esc(a.instructions)}</p>` : ''}
          <ol><li>Read each question carefully before answering.</li><li>Your answers are saved automatically while you work.</li><li>You can move between questions before final submission.</li><li>The assessment timer starts only when you press Start Assessment.</li></ol>
        </section>
        <div class="assessment-lock-note">Once you submit, you will not be able to change your answers.</div>
        <div class="modal-actions"><button class="btn" type="button" onclick="state.pendingAssessmentStartId=null;state.modal=null;render()">Cancel</button><button class="btn primary" type="button" onclick="beginAssessmentNow()">Start Assessment →</button></div>
      </div></div>`;
    }

    if (state.modal === 'submit' && state.exam?.questions?.length) {
      const questions = state.exam.questions;
      const answered = answeredCount(questions);
      const unanswered = questions.length - answered;
      const a = state.exam.assessment;
      return `<div class="modal-backdrop assessment-review-backdrop"><div class="modal assessment-review-modal">
        <div class="assessment-review-icon">✓</div>
        <span class="eyebrow">Final review</span>
        <h2>Review your answers</h2>
        <p>${unanswered ? `You still have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}.` : 'You have answered all questions. Please review before submitting.'}</p>
        <div class="assessment-review-stats">
          <div><strong>${questions.length}</strong><span>Questions</span></div>
          <div><strong>${answered}</strong><span>Answered</span></div>
          <div class="${unanswered ? 'warn' : ''}"><strong>${unanswered}</strong><span>Not answered</span></div>
          <div><strong>${esc(a.durationMinutes || a.duration || '—')}</strong><span>Time limit</span></div>
        </div>
        <div class="assessment-lock-note warning">Once you submit, your assessment will be completed and you will not be able to change your answers.</div>
        <div class="modal-actions assessment-review-actions"><button class="btn" onclick="state.modal=null;render()">← Back to questions</button><button id="confirmAttemptSubmit" class="btn primary" onclick="confirmSubmit()">Submit Assessment</button></div>
      </div></div>`;
    }
    return baseRenderModal();
  };

  window.renderExam = function renderAssessmentExperienceExam() {
    const exam = state.exam;
    if (!exam?.questions?.length) return baseRenderExam();
    const a = exam.assessment;
    const s = getSubject(a.subjectId);
    const qs = exam.questions;
    const q = qs[state.currentQuestion];
    const answered = answeredCount(qs);
    const progress = Math.round(((state.currentQuestion + 1) / qs.length) * 100);
    return `<div class="exam-shell assessment-exam-shell">
      <header class="exam-top assessment-exam-top"><div class="exam-top-inner">
        <div class="assessment-exam-title"><div class="brand-mark">M</div><div><strong>${esc(s?.code || '')} — ${esc(a.title)}</strong><span>${esc(unitText(a) || 'Assessment')}</span></div></div>
        <div class="assessment-timer-box"><span>Time remaining</span><strong id="examTimer">Due ${esc(fmt(exam.attempt.dueAt))}</strong></div>
        <button class="btn small" onclick="exitExam()">Save & exit</button>
      </div></header>
      <main class="exam-main assessment-exam-main">
        <div class="assessment-progress-wrap"><div class="assessment-progress-line"><span style="width:${progress}%"></span></div><small>Question ${state.currentQuestion + 1} of ${qs.length}</small><strong>${progress}%</strong></div>
        <div class="assessment-question-layout">
          <section class="assessment-question-stage">${renderQuestion(q, state.currentQuestion, qs.length)}<div class="bottom-actions assessment-bottom-actions"><button class="btn" ${state.currentQuestion===0?'disabled':''} onclick="goQ(${state.currentQuestion-1})">← Previous</button><button class="btn primary" ${state.currentQuestion===qs.length-1?'disabled':''} onclick="goQ(${state.currentQuestion+1})">Next →</button></div></section>
          <aside class="question-nav assessment-question-nav"><div class="section-head"><div><span class="eyebrow">Navigator</span><h3>Questions</h3></div><strong>${answered}/${qs.length}</strong></div><div class="qnums">${qs.map((question,i)=>`<button class="${i===state.currentQuestion?'active':''} ${hasQuestionAnswer(question)?'answered':''}" onclick="goQ(${i})">${i+1}</button>`).join('')}</div><div class="assessment-nav-legend"><span><i class="answered"></i>Answered</span><span><i class="current"></i>Current</span><span><i></i>Not answered</span></div><button class="btn primary assessment-submit-side" onclick="submitAssessment()">Review & submit</button></aside>
        </div>
      </main></div>`;
  };

  window.renderQuestion = function renderAssessmentExperienceQuestion(q, index, total) {
    if (!q) return baseRenderQuestion(q, index, total);
    const chapter = getChapter(q.chapterId);
    const saveState = state.answerSaveState[q.id];
    const files = questionFiles(state.exam, q);
    const busy = state.fileBusy[q.id];
    let input = '';
    if (q.type === 'MCQ') {
      input = `<div class="options assessment-options">${q.options.map(option => `<button class="option ${state.answers[q.id]===option.key?'selected':''}" onclick="chooseOption('${q.id}','${esc(option.key)}')"><span class="assessment-radio"></span><strong>${esc(option.key)}.</strong><span>${esc(option.text)}</span></button>`).join('')}</div>`;
    } else {
      input = `<div class="answer-box assessment-answer-box"><textarea placeholder="Type your answer here..." oninput="updateTypedAnswer('${q.id}',this.value)">${esc(state.typedAnswers[q.id]||'')}</textarea></div><div class="upload-zone answer-upload"><strong>Upload handwritten answer pages</strong><p>PDF, JPEG, PNG or WebP · up to 10 MB each · 100 MB across this assessment · no page-count limit</p><input id="pageUpload-${q.id}" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" multiple onchange="uploadQuestionPages('${q.id}',this)" ${busy?'disabled':''}><div class="uploaded-files">${files.map(file=>`<div class="uploaded-file"><span><strong>${esc(file.originalName)}</strong><small>${formatFileSize(file.sizeBytes)}</small></span><div class="actions"><button class="btn small" type="button" onclick="viewAttemptFile(${file.id})">View</button><button class="btn small danger" type="button" onclick="removeQuestionPage('${q.id}',${file.id})">Remove</button></div></div>`).join('')}</div>${window.MAM_UPLOADS?.renderUsage(state.exam)||''}${busy?'<small class="muted">Optimizing and uploading securely…</small>':''}</div>`;
    }
    return `<article class="question-card assessment-question-card"><div class="section-head"><div><span class="eyebrow">Question ${index+1}</span><h2>${esc(q.title)}</h2></div><span class="assessment-marks-pill">${esc(q.marks)} mark${Number(q.marks)===1?'':'s'}</span></div><div class="assessment-question-meta"><span>${esc(getSubject(q.subjectId)?.code||'')}</span><span>${chapter?`Unit ${esc(chapter.number)} · ${esc(chapter.name)}`:'Assessment question'}</span><span>${esc(q.type)}</span></div>${q.scenario?`<div class="scenario"><strong>Scenario</strong><p>${esc(q.scenario)}</p></div>`:''}<div class="assessment-question-text">${esc(q.text)}</div>${q.requirements?.length?`<ol class="assessment-requirements">${q.requirements.map(r=>`<li>${esc(r.text)} <strong>(${esc(r.marks)})</strong></li>`).join('')}</ol>`:''}${input}<small id="saveState-${q.id}" class="assessment-save-state">${saveState==='saving'?'Saving…':saveState==='saved'?'✓ Saved':saveState==='error'?'Not saved — retrying on navigation':''}</small></article>`;
  };

  window.renderAttemptResult = function renderAssessmentExperienceResult() {
    if (!state.attemptDetail) return baseRenderAttemptResult();
    const payload = state.attemptDetail;
    const attempt = payload.attempt || {};
    const assessment = payload.assessment || getAssessment(attempt.assessmentId);
    const subject = getSubject(assessment?.subjectId || attempt.subjectId);
    const marks = attempt.marks;
    const max = attempt.maxMarks || assessment?.marks;
    const percentage = Number(max) > 0 && marks != null ? Math.round((Number(marks)/Number(max))*100) : null;
    const base = baseRenderAttemptResult();
    return `<div class="assessment-result-page"><section class="assessment-result-hero panel"><div class="assessment-result-check">✓</div><div><span class="eyebrow">Assessment submitted</span><h1>${esc(assessment?.title || 'Assessment result')}</h1><p>${esc(subject?.code || '')}${subject?.name ? ` · ${esc(subject.name)}` : ''}</p></div>${percentage != null ? `<div class="assessment-result-score"><strong>${esc(marks)} / ${esc(max)}</strong><span>${percentage}%</span></div>` : '<div class="assessment-result-score pending"><strong>Submitted</strong><span>Awaiting final result</span></div>'}</section><div class="assessment-result-existing">${base}</div></div>`;
  };
})();
