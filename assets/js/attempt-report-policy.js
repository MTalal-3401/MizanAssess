/* MizanAssess attempt report policy.
 * Enhances review reports without changing the assessment/marking engine.
 */
(function () {
  const originalRenderAttemptDetail = renderAttemptDetail;
  const originalRenderStoredAnswer = renderStoredAnswer;

  function normalizeQuestionReferences(payload, value) {
    let result = String(value == null ? '' : value);
    const mappings = (payload?.questions || [])
      .map((question, index) => ({ versionId: String(question.versionId), display: index + 1 }))
      .filter(item => item.versionId !== String(item.display))
      .sort((a, b) => b.versionId.length - a.versionId.length);

    for (const item of mappings) {
      const escaped = item.versionId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(`\\bQuestion\\s+${escaped}\\b`, 'gi'), `__MAMQUESTION_${item.display}__`);
      result = result.replace(new RegExp(`\\bQ${escaped}\\b`, 'gi'), `__MAMQ_${item.display}__`);
    }
    for (const item of mappings) {
      result = result.replaceAll(`__MAMQUESTION_${item.display}__`, `Question ${item.display}`);
      result = result.replaceAll(`__MAMQ_${item.display}__`, `Q${item.display}`);
    }
    return result;
  }

  function questionContext(question) {
    const scenario = question.scenario
      ? `<div class="scenario"><strong>Scenario</strong><p>${h(question.scenario)}</p></div>`
      : '';
    const requirements = question.requirements?.length
      ? `<ol class="attempt-review-requirements">${question.requirements.map(item => `<li>${h(item.text)} <strong>(${h(item.marks)})</strong></li>`).join('')}</ol>`
      : '';
    return `<div class="answer-review question-review-prompt"><span class="eyebrow">Question</span>${scenario}<p>${h(question.text || '')}</p>${requirements}</div>`;
  }

  renderStoredAnswer = function (payload, question, index, viewer, canMark) {
    const markup = originalRenderStoredAnswer(payload, question, index, viewer, canMark);
    const context = questionContext(question);
    const sectionHeadEnd = '</span></div>';
    const position = markup.indexOf(sectionHeadEnd);
    if (position < 0) return `${context}${markup}`;
    const insertionPoint = position + sectionHeadEnd.length;
    return `${markup.slice(0, insertionPoint)}${context}${markup.slice(insertionPoint)}`;
  };

  renderAttemptDetail = function (payload, viewer) {
    let markup = originalRenderAttemptDetail(payload, viewer);
    markup = markup.replace('<p>The submitted answers are locked in the database.</p>', '');

    if (viewer === 'student' && payload?.attempt?.status !== 'in_progress') {
      const backButton = '<button class="btn" onclick="nav(\'attempts\')">← Attempt history</button>';
      if (markup.includes(backButton)) {
        markup = markup.replace(
          backButton,
          `${backButton}<button class="btn" onclick="printAttemptHistoryPdf()">Print / Save PDF</button>`,
        );
      }
    }
    return normalizeQuestionReferences(payload, markup);
  };

  function escapePrint(value) {
    return h(value == null ? '' : value);
  }

  function printQuestion(payload, question, index) {
    const answer = (payload.answers || []).find(item => item.questionVersionId === question.id);
    const selected = question.type === 'MCQ'
      ? question.options?.find(option => option.key === answer?.selectedOption)
      : null;
    const answerMarkup = question.type === 'MCQ'
      ? `<div class="response"><h4>Selected answer</h4><p><strong>${escapePrint(answer?.selectedOption || '—')}${answer?.selectedOption ? '. ' : ''}${escapePrint(selected?.text || 'No answer recorded')}</strong></p></div>`
      : `<div class="response"><h4>Student answer</h4><p>${answer?.textAnswer ? escapePrint(answer.textAnswer).replace(/\n/g, '<br>') : 'Written answer supplied on uploaded pages, or no typed answer was retained.'}</p></div>`;

    const awarded = question.type === 'MCQ'
      ? answer?.autoAwardedMarks
      : (answer?.teacherAwardedMarks ?? answer?.aiAwardedMarks);
    const feedback = normalizeQuestionReferences(payload, answer?.teacherFeedback || answer?.aiFeedback || '');
    const resultMarkup = awarded == null && !feedback
      ? ''
      : `<div class="feedback"><h4>Marking</h4>${awarded == null ? '' : `<p><strong>${escapePrint(awarded)} / ${escapePrint(question.marks)}</strong></p>`}${feedback ? `<p>${escapePrint(feedback)}</p>` : ''}</div>`;

    const solution = question.solution
      ? `<div class="solution"><h4>Suggested answer</h4>${question.solution.correctOption ? `<p><strong>Correct option:</strong> ${escapePrint(question.solution.correctOption)}</p>` : ''}${question.solution.suggestedAnswer ? `<p>${escapePrint(question.solution.suggestedAnswer).replace(/\n/g, '<br>')}</p>` : ''}${question.solution.markingScheme ? `<p class="marking-scheme"><strong>Marking scheme</strong><br>${escapePrint(question.solution.markingScheme).replace(/\n/g, '<br>')}</p>` : ''}</div>`
      : '';

    const scenario = question.scenario
      ? `<div class="scenario"><strong>Scenario</strong><p>${escapePrint(question.scenario)}</p></div>`
      : '';
    const requirements = question.requirements?.length
      ? `<ol>${question.requirements.map(item => `<li>${escapePrint(item.text)} <strong>(${escapePrint(item.marks)})</strong></li>`).join('')}</ol>`
      : '';

    return `<article class="question-block">
      <div class="question-head"><div><span>QUESTION ${index + 1}</span><h3>Q${index + 1}. ${escapePrint(question.title || '')}</h3></div><strong>${escapePrint(question.marks)} marks</strong></div>
      ${scenario}
      <div class="question-text"><p>${escapePrint(question.text || '')}</p>${requirements}</div>
      ${answerMarkup}${resultMarkup}${solution}
    </article>`;
  }

  function printDocument(payload) {
    const attempt = payload.attempt;
    const assessment = payload.assessment;
    const subject = getSubject(assessment.subjectId);
    const report = attempt.aiReport || null;
    const questions = (payload.questions || []).map((question, index) => printQuestion(payload, question, index)).join('');
    const normalizedOverall = normalizeQuestionReferences(payload, attempt.examinerComment || '');
    const normalizedAiSummary = normalizeQuestionReferences(payload, report?.overallSummary || '');
    const overallFeedback = normalizedOverall
      ? `<section class="summary"><h2>Overall feedback</h2><p>${escapePrint(normalizedOverall)}</p></section>`
      : '';
    const aiSummary = normalizedAiSummary && normalizedAiSummary !== normalizedOverall
      ? `<section class="summary"><h2>AI examination summary</h2><p>${escapePrint(normalizedAiSummary)}</p></section>`
      : '';
    const score = attempt.marks == null ? titleCase(attempt.status) : `${attempt.marks} / ${attempt.maxMarks}`;

    return `<!doctype html><html><head><meta charset="utf-8"><title>${escapePrint(assessment.title)} - MizanAssess</title>
      <style>
        @page { size: A4; margin: 16mm 15mm 18mm; }
        * { box-sizing: border-box; }
        html, body { margin: 0; padding: 0; }
        body { font-family: Arial, Helvetica, sans-serif; color: #10211a; background: #fff; font-size: 10.5pt; line-height: 1.45; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        body::before { content: 'MizanAssess'; position: fixed; inset: 42% 0 auto; text-align: center; font-size: 60pt; font-weight: 800; letter-spacing: 8px; color: rgba(20,92,59,.045); transform: rotate(-25deg); z-index: -1; }
        .report-header { border-bottom: 4px solid #145c3b; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; gap: 16px; align-items: flex-end; }
        .brand { color: #145c3b; font-weight: 900; font-size: 20pt; }
        .brand small { display: block; color: #b7852d; font-size: 8.5pt; letter-spacing: 1.5px; text-transform: uppercase; margin-top: 2px; }
        .meta { text-align: right; font-size: 9pt; color: #4f6159; }
        h1 { font-size: 18pt; margin: 0 0 4px; }
        h2 { font-size: 12pt; margin: 0 0 7px; color: #145c3b; }
        h3 { font-size: 11pt; margin: 2px 0 0; }
        h4 { margin: 0 0 5px; font-size: 9.5pt; color: #145c3b; text-transform: uppercase; letter-spacing: .4px; }
        p { margin: 5px 0; }
        ol { margin: 7px 0 5px 20px; padding: 0; }
        .score-strip { display: grid; grid-template-columns: 1fr auto; gap: 12px; padding: 10px 12px; background: #f2f7f4; border: 1px solid #d7e4dc; border-left: 4px solid #b7852d; margin-bottom: 14px; }
        .score { font-size: 16pt; font-weight: 900; color: #145c3b; }
        .summary { border: 1px solid #d9e2dd; background: #fbfcfb; padding: 10px 12px; margin: 0 0 12px; break-inside: avoid-page; }
        .question-block { border: 1px solid #d9e2dd; border-radius: 7px; padding: 11px 12px; margin: 0 0 12px; break-inside: avoid-page; background: rgba(255,255,255,.96); }
        .question-head { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 7px; border-bottom: 1px solid #e4ebe7; margin-bottom: 8px; }
        .question-head span { font-size: 8pt; font-weight: 800; color: #b7852d; letter-spacing: 1px; }
        .scenario, .response, .feedback, .solution { margin-top: 9px; padding: 8px 9px; border-left: 3px solid #d6e3dc; background: #f8faf9; }
        .solution { border-left-color: #b7852d; background: #fffaf0; }
        .feedback { border-left-color: #145c3b; }
        .marking-scheme { font-size: 9.5pt; }
        .footer { margin-top: 16px; border-top: 1px solid #d9e2dd; padding-top: 7px; color: #68766f; font-size: 8pt; display: flex; justify-content: space-between; }
        @media screen { body { max-width: 210mm; margin: 20px auto; padding: 12mm; box-shadow: 0 0 30px rgba(0,0,0,.12); } }
      </style></head><body>
      <header class="report-header"><div><div class="brand">MizanAssess<small>Learning & Assessment</small></div></div><div class="meta">Attempt review<br>Generated ${escapePrint(new Date().toLocaleString('en-PK'))}</div></header>
      <h1>${escapePrint(assessment.title)}</h1>
      <div class="score-strip"><div><strong>${escapePrint(subject?.code || '')}</strong> · ${escapePrint(subject?.name || '')}<br><small>${attempt.submittedAt ? `Submitted ${escapePrint(fmt(attempt.submittedAt))}` : `Started ${escapePrint(fmt(attempt.startedAt))}`}</small></div><div class="score">${escapePrint(score)}</div></div>
      ${overallFeedback}${aiSummary}
      <section>${questions}</section>
      <footer class="footer"><span>MizanAssess · Student attempt review</span><span>Questions use the immutable versions saved with this assessment.</span></footer>
      </body></html>`;
  }

  window.printAttemptHistoryPdf = function () {
    const payload = state.attemptDetail;
    if (!payload?.attempt || !payload?.assessment || !payload?.questions?.length) {
      return toast('The attempt report is not available to print yet.');
    }
    if (payload.attempt.status === 'in_progress') {
      return toast('Submit the assessment before printing the attempt history.');
    }

    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '1px';
    frame.style.height = '1px';
    frame.style.border = '0';
    frame.style.opacity = '0';
    document.body.appendChild(frame);

    const printWindow = frame.contentWindow;
    const printDocumentRef = printWindow?.document;
    if (!printWindow || !printDocumentRef) {
      frame.remove();
      return toast('The print view could not be prepared.');
    }

    printDocumentRef.open();
    printDocumentRef.write(printDocument(payload));
    printDocumentRef.close();
    setTimeout(() => {
      try {
        printWindow.focus();
        printWindow.print();
      } finally {
        setTimeout(() => frame.remove(), 1200);
      }
    }, 250);
  };
})();
