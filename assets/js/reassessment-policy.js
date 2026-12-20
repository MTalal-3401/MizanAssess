/* MizanAssess reassessment workflow.
 * AI marking is final by default. Teacher marking is reopened only when the
 * student explicitly requests reassessment of a final AI-marked attempt.
 */
(function () {
  const baseRenderAttemptDetail = renderAttemptDetail;

  function pendingReassessment(attempt) {
    return Boolean(
      attempt?.status === 'marked' &&
      attempt?.finalMarkSource === 'ai' &&
      attempt?.reassessmentStatus === 'pending'
    );
  }

  function canTeacherMarkAttempt(attempt) {
    return attempt?.status === 'submitted' || pendingReassessment(attempt);
  }

  function injectHeaderAction(markup, extra) {
    if (!extra) return markup;
    const start = markup.indexOf('<div class="actions">');
    if (start < 0) return markup;
    const end = markup.indexOf('</div>', start);
    if (end < 0) return markup;
    return `${markup.slice(0, end)}${extra}${markup.slice(end)}`;
  }

  renderAiAttemptReport = function (attempt) {
    const report = attempt?.aiReport;
    if (!report) return '';
    const pending = pendingReassessment(attempt);
    const reassessed = attempt.finalMarkSource === 'teacher' && attempt.reassessmentStatus === 'completed';
    const heading = reassessed ? 'Original AI marking report' : 'Final AI marking report';
    const statusText = reassessed ? 'Reassessed by teacher' : pending ? 'Reassessment requested' : 'AI marked';
    const statusClass = pending ? 'pending' : 'accepted';
    return `<section class="section panel ai-report"><div class="section-head"><div><span class="eyebrow">AI examination report</span><h2>${heading}</h2></div><span class="status ${statusClass}">${statusText}</span></div><p>${h(report.overallSummary||'')}</p><div class="grid two"><div><strong>Strengths</strong>${report.strengths?.length?`<ul>${report.strengths.map(item=>`<li>${h(item)}</li>`).join('')}</ul>`:'<p class="muted">No strengths listed.</p>'}</div><div><strong>Next improvements</strong>${report.improvements?.length?`<ul>${report.improvements.map(item=>`<li>${h(item)}</li>`).join('')}</ul>`:'<p class="muted">No improvements listed.</p>'}</div></div>${attempt.aiMarkedAt?`<small class="muted">AI marked ${h(fmt(attempt.aiMarkedAt))}</small>`:''}</section>`;
  };

  renderAttemptDetail = function (payload, viewer) {
    const attempt = payload?.attempt;
    if (!attempt) return baseRenderAttemptDetail(payload, viewer);
    const pending = pendingReassessment(attempt);

    // The legacy renderer exposes the teacher marking form for status=review.
    // Temporarily present a pending reassessment through that rendering path,
    // while the authoritative database status remains the final `marked` state.
    const actualStatus = attempt.status;
    if (viewer === 'teacher' && pending) attempt.status = 'review';
    let markup;
    try {
      markup = baseRenderAttemptDetail(payload, viewer);
    } finally {
      attempt.status = actualStatus;
    }

    markup = markup
      .replaceAll('Provisional AI result — teacher review requested', 'Final AI result — student requested teacher reassessment')
      .replaceAll('teacher review requested', 'lower-confidence AI item')
      .replaceAll('Review and mark', pending ? 'Reassess and mark' : 'Review and mark')
      .replaceAll('Publish final result', pending ? 'Publish reassessed result' : 'Publish final result');

    if (viewer === 'student') {
      let action = '';
      if (attempt.status === 'marked' && attempt.finalMarkSource === 'ai') {
        action = attempt.reassessmentStatus === 'pending'
          ? '<span class="status pending">Reassessment requested</span>'
          : `<button class="btn" type="button" onclick="requestTeacherReassessment()">Request teacher reassessment</button>`;
      } else if (attempt.status === 'marked' && attempt.finalMarkSource === 'teacher' && attempt.reassessmentStatus === 'completed') {
        action = '<span class="status accepted">Reassessed by teacher</span>';
      }
      markup = injectHeaderAction(markup, action);
    } else if (viewer === 'teacher' && pending) {
      const reason = attempt.reassessmentReason
        ? `<span class="status pending" title="${h(attempt.reassessmentReason)}">Student requested reassessment</span>`
        : '<span class="status pending">Student requested reassessment</span>';
      markup = injectHeaderAction(markup, reason);
    }

    if (attempt.status === 'marked' && attempt.finalMarkSource === 'ai') {
      markup = markup.replace(
        '<span class="eyebrow">Status</span>',
        '<span class="eyebrow">Final AI result</span>',
      );
    } else if (attempt.status === 'marked' && attempt.finalMarkSource === 'teacher' && attempt.reassessmentStatus === 'completed') {
      markup = markup.replace(
        '<span class="eyebrow">Status</span>',
        '<span class="eyebrow">Final reassessed result</span>',
      );
    }
    return markup;
  };

  renderAssessments = function () {
    const rows=data.assessments.map(a=>`<tr class="clickable" onclick="editAssessment('${a.id}')"><td><strong>${h(a.title)}</strong><br><small>${h(fmt(a.releaseAt))}</small></td><td>${h(getSubject(a.subjectId)?.code||'')}</td><td>${a.chapterIds.map(id=>`Ch ${getChapter(id)?.number}`).join(', ')||'—'}</td><td>${a.questionIds.length}</td><td>${a.marks}</td><td><span class="status ${assessmentStatusClass(a)}">${assessmentStatus(a)}</span></td></tr>`).join('');
    const markingQueue=data.attempts.filter(attempt=>attempt.status==='submitted'||attempt.reassessmentStatus==='pending').sort((a,b)=>new Date(a.reassessmentRequestedAt||a.submittedAt||a.startedAt)-new Date(b.reassessmentRequestedAt||b.submittedAt||b.startedAt));
    const queueCards=markingQueue.map(attempt=>{const assessment=getAssessment(attempt.assessmentId),student=getStudent(attempt.studentId),subject=getSubject(assessment?.subjectId||attempt.subjectId),reassessment=attempt.reassessmentStatus==='pending';return `<button class="attempt-card attempt-link" onclick="openTeacherAttempt('${attempt.id}')"><div class="section-head"><div><strong>${h(assessment?.title||attempt.assessmentTitle||'Assessment')}</strong><p>${h(student?.crn||'')} · ${h(student?.name||'Student')} · ${h(subject?.code||'')}</p></div><span class="status pending">${reassessment?'Reassessment requested':'Awaiting manual marking'}</span></div><p>${reassessment?`Requested ${h(fmt(attempt.reassessmentRequestedAt))} · current AI result ${attempt.marks}/${attempt.maxMarks}`:`Submitted ${h(fmt(attempt.submittedAt))} · ${attempt.maxMarks} marks`}</p>${reassessment&&attempt.reassessmentReason?`<p class="muted">Student note: ${h(attempt.reassessmentReason)}</p>`:''}</button>`}).join('');
    return `${pageHead('Assessment management','Assessments','Create scheduled assessments, assign enrolled students and publish a secure attempt window.',`<button class="btn primary" onclick="newAssessment()">Create assessment</button>`)}<section class="panel"><div class="table-wrap"><table class="data-table"><thead><tr><th>Assessment</th><th>Subject</th><th>Chapters</th><th>Questions</th><th>Marks</th><th>Status</th></tr></thead><tbody>${rows||'<tr><td colspan="6"><div class="empty">No live assessments.</div></td></tr>'}</tbody></table></div></section><section class="section panel"><div class="section-head"><div><h2>Teacher action queue</h2><p>Unmarked fallback submissions and student-requested reassessments waiting for teacher action.</p></div><span>${markingQueue.length} waiting</span></div>${queueCards||'<div class="empty">No attempts require teacher action.</div>'}</section>`;
  };

  window.requestTeacherReassessment = async function () {
    const payload = state.attemptDetail;
    const attempt = payload?.attempt;
    if (!attempt || attempt.status !== 'marked' || attempt.finalMarkSource !== 'ai') {
      return toast('Only a final AI-marked attempt can be requested for reassessment.');
    }
    if (attempt.reassessmentStatus === 'pending') return toast('A reassessment request is already pending.');

    const reason = window.prompt(
      'Optional: tell the teacher why you want this assessment reassessed. The current AI mark remains the final result until the teacher publishes a reassessed result.',
      '',
    );
    if (reason === null) return;
    if (reason.length > 2000) return toast('Please keep the reassessment note within 2000 characters.');

    try {
      const result = await window.MAM_SUPABASE.requestAttemptReassessment(attempt.publicId, reason);
      attempt.reassessmentStatus = result.status;
      attempt.reassessmentRequestedAt = result.requestedAt;
      attempt.reassessmentReason = result.reason;
      attempt.reassessmentCompletedAt = result.completedAt;
      attempt.reassessmentCompletedBy = result.completedBy;
      await refreshAssessmentData();
      toast('Reassessment request sent to your teacher.');
      render();
    } catch (error) {
      toast(error?.message || 'The reassessment request could not be sent.');
    }
  };

  finalizeTeacherMarking = async function (event) {
    event.preventDefault();
    const payload=state.attemptDetail,written=payload?.questions?.filter(question=>question.type!=='MCQ')||[];
    const reassessment=pendingReassessment(payload?.attempt);
    if(!payload||!canTeacherMarkAttempt(payload.attempt)||!written.length)return toast('This attempt is not awaiting teacher marking or reassessment.');
    const marks=written.map(question=>Number($(`#mark-${question.id}`)?.value)),feedback=written.map(question=>$(`#feedback-${question.id}`)?.value.trim()||'');
    if(marks.some((mark,index)=>!Number.isFinite(mark)||mark<0||mark>written[index].marks))return toast('Enter a valid mark within each question maximum.');
    const button=$('#publishMarkedResult');button.disabled=true;button.textContent=reassessment?'Publishing reassessment…':'Publishing…';
    try{
      const result=await window.MAM_SUPABASE.finalizeAttemptMarking({attemptPublicId:payload.attempt.publicId,questionVersionIds:written.map(question=>question.versionId),marks,feedback,examinerComment:$('#examinerComment')?.value.trim()||''});
      await refreshAssessmentData();state.attemptDetail=result;state.selectedAttemptId=result.attempt.id;toast(reassessment?'Reassessed result published to the student.':'Final result published to the student.');render();scrollTo(0,0);
    }catch(error){button.disabled=false;button.textContent=reassessment?'Publish reassessed result':'Publish final result';toast(error?.message||(reassessment?'The reassessed result could not be published.':'The final result could not be published.'));}
  };
})();
