/* Student solution release controls. The server remains authoritative for solution content. */
(function () {
  'use strict';

  const solutionStatuses = new Set(['submitted', 'marking', 'review', 'marked']);

  window.studentSolutionReleased = function studentSolutionReleased(assessment, attempt) {
    const releaseAt = assessment?.solutionReleaseAt ? new Date(assessment.solutionReleaseAt).getTime() : NaN;
    const status = String(attempt?.status || '').toLowerCase();
    return Boolean(
      Number.isFinite(releaseAt) &&
      releaseAt <= Date.now() &&
      attempt?.submittedAt &&
      solutionStatuses.has(status)
    );
  };

  window.openPublishedSolution = async function openPublishedSolution(attemptId) {
    if (!attemptId || !window.MAM_SUPABASE?.configured()) return;
    try {
      // Always fetch a fresh, server-authorized attempt payload. The browser never
      // reads model answers directly from the Question Bank or trusts local timing.
      const payload = await window.MAM_SUPABASE.getAssessmentAttempt(attemptId);
      const solutionsAvailable = Boolean(payload?.questions?.some(question => question.solution));
      if (!solutionsAvailable) {
        const releaseAt = payload?.assessment?.solutionReleaseAt;
        const futureRelease = releaseAt && new Date(releaseAt).getTime() > Date.now();
        return toast(futureRelease ? `The solution will be available ${fmt(releaseAt)}.` : 'The solution is not available yet.');
      }

      state.attemptDetail = payload;
      state.selectedAttemptId = payload.attempt.id;
      state.aiMarking = false;
      state.showPublishedAnswers = true;
      state.route = 'result';
      render();
      scrollTo(0, 0);
    } catch (error) {
      toast(error?.message || 'The published solution could not be opened.');
    }
  };

  // Explain marks lost without bypassing the server's scheduled answer-release policy.
  // PRC MCQs are rule-marked rather than AI-marked; do not label them as AI feedback.
  const baseRenderStoredAnswer = renderStoredAnswer;
  renderStoredAnswer = function renderStoredAnswerWithCorrections(payload,question,index,viewer,canMark){
    const original=baseRenderStoredAnswer(payload,question,index,viewer,canMark);
    if(viewer!=='student' || !['marked','released','completed'].includes(String(payload?.attempt?.status||'').toLowerCase())) return original;
    const answer=(payload.answers||[]).find(a=>String(a.questionVersionId)===String(question.id));
    if(!answer)return original;
    const marks=question.type==='MCQ'?answer.autoAwardedMarks:(answer.teacherAwardedMarks??answer.aiAwardedMarks);
    if(marks==null||Number(marks)>=Number(question.marks))return original;
    const safe=value=>typeof h==='function'?h(value):String(value??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
    const available=Boolean(
      payload.assessment?.solutionReleaseAt &&
      Date.parse(payload.assessment.solutionReleaseAt)<=Date.now() &&
      payload.attempt?.submittedAt &&
      question.solution
    );
    let note='';
    if(question.type==='MCQ'){
      const answerKey=available?question.solution?.correctOption:null;
      const option=answerKey?(question.options||[]).find(o=>String(o.key)===String(answerKey)):null;
      const guidance=available?String(question.solution.markingScheme||question.solution.suggestedAnswer||'').trim():'';
      note='<strong>Incorrect answer — '+safe(marks)+' / '+safe(question.marks)+'</strong>'+
        (answerKey?'<p><strong>Correct option:</strong> '+safe(answerKey)+(option?' — '+safe(option.text):'')+'</p>':'<p>Your selected option did not match the marking key.</p>')+
        (guidance?'<p><strong>Explanation:</strong> '+safe(guidance).replace(/\n/g,'<br>')+'</p>':'')+
        (!available?'<p>Corrections and the answer key will appear after the scheduled solution-release time.</p>':'');
    }else{
      const improvements=Array.isArray(answer.aiImprovements)?answer.aiImprovements.filter(Boolean):[];
      if(improvements.length) note='<strong>Where marks were lost</strong><ul>'+improvements.map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>';
      else if(!answer.aiFeedback&&!answer.teacherFeedback)note='<strong>Review needed</strong><p>Some marks were not awarded. See the published marking scheme when it becomes available, or ask the Teacher for question-specific feedback.</p>';
    }
    return note?original.replace(/<\/article>\s*$/, '<div class="answer-review paper-note student-correction-guidance">'+note+'</div></article>'):original;
  };

  // Rule-marked MCQ reports must not be misrepresented as AI commentary.
  const baseRenderAttemptDetail = renderAttemptDetail;
  renderAttemptDetail = function renderAttemptDetailWithLearningReview(payload,viewer){
    let markup=baseRenderAttemptDetail(payload,viewer);
    if(viewer!=='student'||String(payload?.attempt?.finalMarkSource||'').toLowerCase()!=='rules')return markup;
    return markup
      .replace('AI performance feedback','Automatic MCQ results')
      .replace('Your assessment feedback','Review incorrect answers below')
      .replace('AI recommendation','Learning recommendation')
      .replace('Review the marked questions you answered correctly and continue building on those concepts.','Your correctly answered questions are shown below.')
      .replace('Use the question feedback below to identify the concepts that need more practice.','Incorrect MCQs are identified below, with the authorized correct option and explanation after answer release.')
      .replace('Review your marked answers, revisit weaker concepts in the study text, and practise similar questions before the next assessment.','Review the incorrect questions below and revisit the relevant accounting concepts.');
  };
})();
