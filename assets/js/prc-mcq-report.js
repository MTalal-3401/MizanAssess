/* PRC rule-marked MCQs: generate a narrative without re-marking or exposing answer keys. */
(function () {
  'use strict';
  const base = window.renderAttemptResult;
  const baseTeacher = window.renderTeacherAttempt;
  if (typeof base !== "function") return;
  const reports = new Map();
  const busy = new Set();
  const esc = (value) => String(value ?? "").replace(/[&<>'"]/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[char]));
  function eligible(payload) {
    const attempt = payload?.attempt;
    const qs = payload?.questions;
    return Boolean(attempt && attempt.publicId && attempt.marks != null
      && attempt.status === "marked" && attempt.finalMarkSource === "rules"
      && Array.isArray(qs) && qs.length > 0
      && qs.every(q => String(q.type).toLowerCase() === "mcq"));
  }
  function renderItems(items, fallback) {
    return Array.isArray(items) && items.length
      ? "<ul>" + items.map(item => "<li>" + esc(item) + "</li>").join("") + "</ul>"
      : "<p>" + esc(fallback) + "</p>";
  }
  window.runMcqPerformanceReport = async function runMcqPerformanceReport() {
    const payload = state.attemptDetail;
    if (!eligible(payload)) return;
    const id = payload.attempt.publicId;
    if (busy.has(id)) return;
    busy.add(id);
    render();
    try {
      if (!window.supabaseClient) throw new Error("The AI performance service is unavailable.");
      const response = await window.supabaseClient.functions.invoke("generate-ai-summary", {
        body: { attemptPublicId: id }
      });
      if (response.error) {
        let detail = null;
        try {
          if (response.error.context?.json) detail = await response.error.context.json();
        } catch (_) {}
        throw new Error(detail?.error || response.error.message || "AI performance reporting failed.");
      }
      if (response.data?.reportType !== "mcq_performance" || !response.data?.content) {
        throw new Error(response.data?.error || "The AI performance report was not returned.");
      }
      reports.set(id, response.data);
      if (typeof toast === "function") toast(response.data.cached
        ? "Your saved AI performance report is ready."
        : "AI performance report generated.");
    } catch (error) {
      if (typeof toast === "function") toast(error?.message || "The AI performance report could not be generated.");
    } finally {
      busy.delete(id);
      if (state.attemptDetail?.attempt?.publicId === id) render();
    }
  };
  window.renderAttemptResult = function renderPrcMcqReport() {
    const existing = base();
    const payload = state.attemptDetail;
    if (!eligible(payload)) return existing;
    const id = payload.attempt.publicId;
    const report = reports.get(id);
    const loading = busy.has(id);
    const title = esc(payload.assessment?.title || "this assessment");
    const cta = "<section class='panel student-ai-marking-cta prc-mcq-cta' data-mcq-ai-cta>"
      + "<div class='student-ai-marking-cta-copy'><span class='eyebrow'>AI performance analysis available</span>"
      + "<h2>" + (report ? "Your AI report is ready" : "Generate your AI performance report") + "</h2>"
      + "<p>Your MCQs have already been marked automatically. AI can analyse your existing scores, identify stronger and weaker topics, and recommend a revision plan. It will not change your marks.</p></div>"
      + "<button id='runMcqPerformanceReport' class='btn gold student-ai-marking-cta-button' type='button' "
      + "onclick='runMcqPerformanceReport()' aria-label='Generate AI performance report for " + title + "' "
      + (loading ? "disabled " : "") + ">"
      + (loading ? "Analysing results…" : report ? "Retrieve saved AI report" : "Generate AI performance report")
      + "</button></section>";
    const reportMarkup = report
      ? "<section class='panel prc-mcq-report' data-mcq-ai-report>"
        + "<div class='section-head'><div><span class='eyebrow'>AI performance report</span><h2>Assessment learning diagnosis</h2></div>"
        + "<span class='status accepted'>Report ready</span></div>"
        + "<p class='prc-mcq-report-summary'>" + esc(report.content.summary) + "</p>"
        + "<div class='prc-mcq-report-grid'>"
        + "<div><h3>Strengths</h3>" + renderItems(report.content.strengths, "No specific strength is established by these results.") + "</div>"
        + "<div><h3>Topics to improve</h3>" + renderItems(report.content.improvements, "No weakness was established in the assessed topics.") + "</div>"
        + "<div><h3>Revision plan</h3>" + renderItems(report.content.next_steps, "Keep practising the assessed topics.") + "</div></div>"
        + "<small>AI interpretation of system-awarded scores. Marks are unchanged; unreleased answer keys are not used.</small>"
        + "</section>" : "";
    // Base advice is deterministic until the model report above has actually loaded.
    const truthfulBase = existing.replace("AI performance feedback", "Score-based performance overview")
      .replace("AI recommendation", "Study recommendation");
    return "<div class='student-ai-marking-result-wrap'>" + cta + reportMarkup + truthfulBase + "</div>";
  };
  // Teacher Portal: staff may request a student's already-scored MCQ narrative.
  // The authenticated Edge Function rechecks the caller's active staff role,
  // so this UI control does not grant access to anyone else.
  if (typeof baseTeacher === "function") {
    window.renderTeacherAttempt = function renderTeacherMcqReport() {
      const existing = baseTeacher();
      const payload = state.attemptDetail;
      if (!eligible(payload)) return existing;
      const id = payload.attempt.publicId;
      const report = reports.get(id);
      const loading = busy.has(id);
      const title = esc(payload.assessment?.title || "this assessment");
      const action = "<section class='panel student-ai-marking-cta prc-mcq-cta' data-teacher-mcq-ai-cta>"
        + "<div class='student-ai-marking-cta-copy'><span class='eyebrow'>Teacher AI reporting</span>"
        + "<h2>" + (report ? "Student AI performance report" : "Generate student's AI performance report") + "</h2>"
        + "<p>The student's MCQs have already been automatically marked. Request AI feedback on their results and revision priorities without changing any marks.</p></div>"
        + "<button class='btn gold student-ai-marking-cta-button' type='button' "
        + "onclick='runMcqPerformanceReport()' aria-label='Generate student AI performance report for " + title + "' "
        + (loading ? "disabled " : "") + ">"
        + (loading ? "Analysing results…" : report ? "Retrieve saved report" : "Generate AI report for student")
        + "</button></section>";
      const detail = report
        ? "<section class='panel prc-mcq-report' data-teacher-mcq-ai-report>"
          + "<div class='section-head'><div><span class='eyebrow'>AI learning diagnosis</span><h2>Student performance report</h2></div></div>"
          + "<p class='prc-mcq-report-summary'>" + esc(report.content.summary) + "</p>"
          + "<div class='prc-mcq-report-grid'>"
          + "<div><h3>Strengths</h3>" + renderItems(report.content.strengths, "No particular strength is established.") + "</div>"
          + "<div><h3>Areas to improve</h3>" + renderItems(report.content.improvements, "No weakness was established.") + "</div>"
          + "<div><h3>Revision plan</h3>" + renderItems(report.content.next_steps, "Continue assessed-topic practice.") + "</div></div>"
          + "<small>AI feedback only. All system-awarded MCQ marks remain unchanged.</small></section>"
        : "";
      return action + detail + existing;
    };
  }

})();