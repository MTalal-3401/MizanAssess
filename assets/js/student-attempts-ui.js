/* Student Attempts page redesign. Presentation-only override preserving existing attempt actions. */
(function () {
  'use strict';

  const baseRenderStudentAttempts = window.renderStudentAttempts;
  if (typeof baseRenderStudentAttempts !== 'function') return;

  const safe = (value = '') => String(value).replace(/[&<>'\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));

  function scorePercent(attempt) {
    if (attempt?.marks == null || !Number(attempt?.maxMarks)) return null;
    return Math.round((Number(attempt.marks) / Number(attempt.maxMarks)) * 100);
  }

  function attemptSubject(attempt) {
    const assessment = getAssessment(attempt.assessmentId);
    return getSubject(assessment?.subjectId || attempt.subjectId);
  }

  function attemptAssessment(attempt) {
    return getAssessment(attempt.assessmentId);
  }

  function attemptStatusLabel(attempt) {
    const status = String(attempt?.status || '').toLowerCase();
    if (status === 'in_progress') return 'In Progress';
    if (status === 'marked') return 'Completed';
    if (status === 'submitted') return 'Submitted';
    return typeof titleCase === 'function' ? titleCase(status) : status;
  }

  function attemptStatusClass(attempt) {
    const status = String(attempt?.status || '').toLowerCase();
    if (status === 'marked') return 'accepted';
    if (status === 'submitted' || status === 'in_progress') return 'pending';
    return '';
  }

  function attemptAction(attempt) {
    const assessment = attemptAssessment(attempt);
    if (String(attempt.status).toLowerCase() === 'in_progress' && assessment) {
      return `<button class="btn small" type="button" onclick="startAssessment('${safe(assessment.id)}')">Resume</button>`;
    }
    const solution = window.studentSolutionReleased?.(assessment, attempt)
      ? `<button class="btn small" type="button" onclick="openPublishedSolution('${safe(attempt.id)}')">View solution</button>` : '';
    return `<button class="btn small primary" type="button" onclick="openResult('${safe(attempt.id)}')">View</button>` + solution;
  }

  function attemptRow(attempt, index) {
    const assessment = attemptAssessment(attempt);
    const subject = attemptSubject(attempt);
    const pct = scorePercent(attempt);
    const searchText = [assessment?.title, attempt.assessmentTitle, subject?.code, subject?.name, attemptStatusLabel(attempt)].filter(Boolean).join(' ').toLowerCase();
    return `<div class="student-attempts-row" data-attempt-row data-subject="${safe(subject?.id || '')}" data-status="${safe(String(attempt.status || '').toLowerCase())}" data-search="${safe(searchText)}">
      <span class="student-attempts-index">${index + 1}</span>
      <div><strong>${safe(assessment?.title || attempt.assessmentTitle || attempt.assessmentId)}</strong></div>
      <span><span class="student-attempts-subject-chip">${safe(subject?.code || '—')}</span><small>${safe(subject?.name || '')}</small></span>
      <span>${safe(fmt(attempt.submittedAt || attempt.startedAt))}</span>
      <span class="student-attempts-score">${pct == null ? '—' : `${pct}%`}<small>${attempt.marks == null ? '' : `${safe(attempt.marks)}/${safe(attempt.maxMarks)}`}</small></span>
      <span class="status ${attemptStatusClass(attempt)}">${safe(attemptStatusLabel(attempt))}</span>
      <span>${attemptAction(attempt)}</span>
    </div>`;
  }

  window.filterStudentAttemptsUI = function filterStudentAttemptsUI() {
    const subject = document.querySelector('#studentAttemptsSubject')?.value || '';
    const status = document.querySelector('#studentAttemptsStatus')?.value || '';
    const query = (document.querySelector('#studentAttemptsSearch')?.value || '').trim().toLowerCase();
    let visible = 0;
    document.querySelectorAll('[data-attempt-row]').forEach(row => {
      const matchesSubject = !subject || row.dataset.subject === subject;
      const matchesStatus = !status || row.dataset.status === status;
      const matchesQuery = !query || (row.dataset.search || '').includes(query);
      const show = matchesSubject && matchesStatus && matchesQuery;
      row.hidden = !show;
      if (show) visible += 1;
    });
    const empty = document.querySelector('#studentAttemptsFilteredEmpty');
    if (empty) empty.hidden = visible !== 0;
  };

  window.renderStudentAttempts = function renderStudentAttemptsRedesign() {
    const student = currentStudent();
    if (!student) return baseRenderStudentAttempts();

    const attempts = studentAttempts(student).slice().sort((a, b) => new Date(b.submittedAt || b.startedAt || 0) - new Date(a.submittedAt || a.startedAt || 0));
    const completed = attempts.filter(a => String(a.status).toLowerCase() === 'marked');
    const pending = attempts.filter(a => ['in_progress', 'submitted'].includes(String(a.status).toLowerCase()));
    const scoreValues = completed.map(scorePercent).filter(Number.isFinite);
    const average = scoreValues.length ? Math.round(scoreValues.reduce((sum, value) => sum + value, 0) / scoreValues.length) : 0;
    const subjects = [...new Map(attempts.map(a => attemptSubject(a)).filter(Boolean).map(s => [s.id, s])).values()];
    const insight = data.performance?.[student.id]?.summary || (completed.length ? `You have completed ${completed.length} attempt${completed.length === 1 ? '' : 's'} with an average score of ${average}%.` : 'Complete an assessment to build your performance summary.');

    return `<div class="student-attempts-page">
      <section class="student-attempts-page-head"><span class="student-attempts-section-icon">▤</span><div><h1>My Attempts</h1><p>View and manage all your assessment attempts across subjects.</p></div></section>

      <section class="panel ai-box student-attempts-ai-card student-attempts-ai-wide">
        <div class="student-attempts-ai-head"><div><span class="eyebrow">AI performance summary</span><h2>Current position</h2></div><button class="btn small" type="button" data-mam-insight-refresh>↻ Refresh insight</button></div>
        <div class="student-attempts-ai-grid">
          <div class="student-attempts-overall"><div class="student-attempts-score-ring" style="--score:${average}"><strong>${scoreValues.length ? average+'%' : '—'}</strong></div><b>${scoreValues.length ? completed.reduce((s,a)=>s+Number(a.marks||0),0)+' marks across '+completed.length+' marked '+(completed.length===1?'assessment':'assessments') : 'No marked assessments yet'}</b><small>${completed.length} completed ${completed.length===1?'assessment':'assessments'}</small></div>
          <div class="student-attempts-ai-point"><h3>✓ What you’re doing well</h3><p class="ai-insight-strengths">${safe(completed.length ? 'Your available assessment evidence is being analysed to identify your strongest concepts and units.' : 'Complete your first assessment to establish an initial evidence-based strength profile.')}</p></div>
          <div class="student-attempts-ai-point"><h3>△ Areas to focus on</h3><p class="ai-insight-priorities">${safe(completed.length ? 'The AI will use your marked answers to identify the concepts and units that need the most attention.' : 'Start with the next available assessment and use its feedback to identify your first focus areas.')}</p></div>
          <div class="student-attempts-ai-point recommendation"><h3>💡 AI recommendation</h3><p class="ai-insight-summary">${safe(insight)}</p></div>
        </div>
        <div class="ai-insight-footer" hidden></div>
      </section>

      <section class="panel student-attempts-main">
        <div class="student-attempts-toolbar-head"><div class="student-attempts-title"><span class="student-attempts-section-icon">▤</span><div><h2>All Attempts</h2><p>Your assessment attempts across all subjects.</p></div></div>
          <div class="student-attempts-controls">
            <select id="studentAttemptsSubject" onchange="filterStudentAttemptsUI()"><option value="">All subjects</option>${subjects.map(s => `<option value="${safe(s.id)}">${safe(s.code)} — ${safe(s.name)}</option>`).join('')}</select>
            <select id="studentAttemptsStatus" onchange="filterStudentAttemptsUI()"><option value="">All statuses</option><option value="marked">Completed</option><option value="submitted">Submitted</option><option value="in_progress">In Progress</option></select>
            <input id="studentAttemptsSearch" type="search" placeholder="Search attempts..." oninput="filterStudentAttemptsUI()" />
          </div>
        </div>
        <div class="student-attempts-table">
          <div class="student-attempts-head"><span>#</span><span>Assessment</span><span>Subject</span><span>Date</span><span>Score</span><span>Status</span><span>Actions</span></div>
          ${attempts.length ? attempts.map(attemptRow).join('') : ''}
          <div class="student-attempts-empty" ${attempts.length ? 'hidden' : ''}><div class="student-attempts-empty-icon">☑</div><strong>No attempts yet</strong><span>Once you start attempting assessments, your history will appear here.</span></div>
          <div class="student-attempts-empty" id="studentAttemptsFilteredEmpty" hidden><div class="student-attempts-empty-icon">⌕</div><strong>No matching attempts</strong><span>Try changing your search or filters.</span></div>
        </div>
      </section>
    </div>`;
  };
})();
