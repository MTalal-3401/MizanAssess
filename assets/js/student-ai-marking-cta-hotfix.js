/* Ensures submitted written assessments expose the AI marking action immediately. */
(function () {
  'use strict';

  const baseRenderAttemptResult = window.renderAttemptResult;
  if (typeof baseRenderAttemptResult !== 'function') return;

  function esc(value = '') {
    return String(value).replace(/[&<>'"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c]));
  }

  function isWrittenQuestion(question) {
    const type = String(question?.type || question?.questionType || '').trim().toLowerCase();
    return type !== 'mcq' && type !== 'multiple choice' && type !== 'multiple_choice';
  }

  function canRequestAiMarking(payload) {
    if (!payload?.attempt) return false;
    const attempt = payload.attempt;
    const status = String(attempt.status || '').trim().toLowerCase();
    const hasWritten = Array.isArray(payload.questions) && payload.questions.some(isWrittenQuestion);
    const alreadyMarkedByAi = Boolean(attempt.aiReport || attempt.aiMarkedAt || attempt.ai_marked_at);
    return status === 'submitted' && hasWritten && !alreadyMarkedByAi;
  }

  window.renderAttemptResult = function renderAttemptResultWithAiCta() {
    const base = baseRenderAttemptResult();
    const payload = state.attemptDetail;
    if (window.MIZAN_RUNTIME_CONFIG?.MOCK_AI_ENABLED !== true || !canRequestAiMarking(payload)) return base;

    const busy = Boolean(state.aiMarking);
    const assessment = payload.assessment || {};
    const title = assessment.title || 'this assessment';
    const cta = `<section class="panel student-ai-marking-cta" data-student-ai-marking-cta>
      <div class="student-ai-marking-cta-copy">
        <span class="eyebrow">Mock review available</span>
        <h2>Test the review workflow</h2>
        <p>Your written answers have been submitted successfully. This local mock generates placeholders only. No answer is academically graded; your examiner enters and publishes the final marks.</p>
        <small>This action is available immediately after submission and is not dependent on the result announcement date.</small>
      </div>
      <button id="runAiMarkingPrimary" class="btn gold student-ai-marking-cta-button" type="button" onclick="runAiAttemptMarking()" ${busy ? 'disabled' : ''} aria-label="Generate mock review draft for ${esc(title)}">${busy ? 'Examining attempt…' : 'Generate mock review draft'}</button>
    </section>`;

    return `<div class="student-ai-marking-result-wrap">${cta}${base}</div>`;
  };
})();
