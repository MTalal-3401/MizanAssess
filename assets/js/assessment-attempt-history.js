/* Teacher-only assessment attempt history; no modifications to marks or reports. */
(function () {
  'use strict';
  const previous = window.renderAssessments;
  if (typeof previous !== 'function') return;

  const limit = 10;
  const fields = ['search', 'studentId', 'assessmentId', 'subjectId', 'status', 'fromDate', 'toDate'];
  const esc = value => String(value ?? '').replace(/[&<>'"]/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[char]));
  const statusNames = {
    in_progress: 'In progress', submitted: 'Submitted',
    review: 'Awaiting teacher review', marked: 'Marked',
    released: 'Released', completed: 'Completed'
  };
  const statusKey = a => String(a.status || '').toLowerCase();
  const statusName = key => statusNames[key] || key.replace(/_/g, ' ') || 'Unknown';
  const student = a => getStudent(a.studentId);
  const assessment = a => getAssessment(a.assessmentId);
  const subject = a => getSubject(assessment(a)?.subjectId || a.subjectId);
  const subjectId = a => String(assessment(a)?.subjectId || a.subjectId || '');
  const studentName = a => student(a)?.name || 'Student unavailable';
  const assessmentName = a => assessment(a)?.title || a.assessmentTitle || 'Assessment unavailable';
  const dateOf = a => a.startedAt || a.submittedAt || a.markedAt || '';
  const dateKey = value => {
    const date = value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '';
  };
  const shownDate = value => value ? esc(fmt(value)) : '—';

  function uiState() {
    state.assessmentUi = state.assessmentUi || {};
    if (!state.assessmentUi.history) {
      state.assessmentUi.history = {
        search: '', studentId: '', assessmentId: '', subjectId: '',
        status: '', fromDate: '', toDate: '', page: 1
      };
    }
    return state.assessmentUi.history;
  }
  function matches(a, f) {
    if (f.studentId && a.studentId !== f.studentId) return false;
    if (f.assessmentId && a.assessmentId !== f.assessmentId) return false;
    if (f.subjectId && subjectId(a) !== f.subjectId) return false;
    if (f.status && statusKey(a) !== f.status) return false;
    const day = dateKey(dateOf(a));
    if (f.fromDate && (!day || day < f.fromDate)) return false;
    if (f.toDate && (!day || day > f.toDate)) return false;
    if (f.search.trim()) {
      const searchText = [
        studentName(a), student(a)?.crn, assessmentName(a),
        subject(a)?.name, subject(a)?.code, statusName(statusKey(a))
      ].map(value => String(value || '').toLowerCase()).join(' ');
      if (!searchText.includes(f.search.trim().toLowerCase())) return false;
    }
    return true;
  }
  function option(value, label, selected) {
    return '<option value="' + esc(value) + '"' +
      (String(value) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
  }
  function selector(title, key, items, f) {
    return '<label class="attempt-history-field"><span>' + esc(title) +
      '</span><select aria-label="' + esc(title) +
      '" onchange="setAssessmentHistoryFilter(\'' + key + '\',this.value)">' +
      option('', 'All ' + title.toLowerCase(), f[key]) +
      items.map(item => option(item[0], item[1], f[key])).join('') + '</select></label>';
  }
  function score(a) {
    if (a.marks == null || a.maxMarks == null) return '—';
    const earned = Number(a.marks), max = Number(a.maxMarks);
    if (!Number.isFinite(earned) || !Number.isFinite(max)) return '—';
    return esc(earned) + '/' + esc(max) +
      (max > 0 ? ' (' + Math.round(earned / max * 100) + '%)' : '');
  }
  function row(a) {
    const status = statusKey(a);
    const tone = ['marked', 'released', 'completed'].includes(status) ? 'accepted'
      : ['in_progress', 'submitted', 'review'].includes(status) ? 'pending' : '';
    const source = { rules: 'Automatic', teacher: 'Teacher', ai: 'AI' }[
      String(a.finalMarkSource || '').toLowerCase()
    ] || '—';
    return '<tr>' +
      '<td><strong>' + esc(studentName(a)) + '</strong><small>Candidate ID ' +
        esc(student(a)?.crn || '—') + '</small></td>' +
      '<td><strong>' + esc(assessmentName(a)) + '</strong></td>' +
      '<td>' + esc(subject(a)?.code || '—') + '</td>' +
      '<td>' + shownDate(a.startedAt) + '</td>' +
      '<td>' + shownDate(a.submittedAt) + '</td>' +
      '<td><span class="status ' + tone + '">' + esc(statusName(status)) + '</span></td>' +
      '<td><strong>' + score(a) + '</strong><small>' + esc(source) + '</small></td>' +
      '<td><button class="btn small" type="button" onclick="openTeacherAttempt(\'' +
        esc(a.publicId || a.id) + '\')">View attempt</button></td></tr>';
  }
  function uniqueOptions(attempts, keyFn, labelFn) {
    return [...new Set(attempts.map(keyFn).filter(Boolean))]
      .map(key => [String(key), labelFn(key, attempts)])
      .sort((a, b) => a[1].localeCompare(b[1]));
  }
  function historySection() {
    const f = uiState();
    const all = (data.attempts || []).slice().sort((a, b) =>
      (new Date(dateOf(b)).getTime() || 0) - (new Date(dateOf(a)).getTime() || 0) ||
      Number(b.dbId || 0) - Number(a.dbId || 0)
    );
    const filtered = all.filter(a => matches(a, f));
    const pages = Math.max(1, Math.ceil(filtered.length / limit));
    f.page = Math.max(1, Math.min(Number(f.page) || 1, pages));
    const first = (f.page - 1) * limit;
    const visible = filtered.slice(first, first + limit);
    const students = uniqueOptions(all, a => a.studentId, id => {
      const found = getStudent(id);
      return found ? found.name + (found.crn ? ' · ' + found.crn : '') : 'Student unavailable';
    });
    const assessments = uniqueOptions(all, a => a.assessmentId, (id, items) =>
      getAssessment(id)?.title || items.find(a => a.assessmentId === id)?.assessmentTitle || 'Assessment unavailable');
    const subjects = uniqueOptions(all, subjectId, id => {
      const found = getSubject(id);
      return found ? found.code + ' — ' + found.name : 'Subject unavailable';
    });
    const statuses = uniqueOptions(all, statusKey, statusName);
    const changed = fields.some(key => Boolean(f[key]));
    const dateFilter = (label, key) => '<label class="attempt-history-field"><span>' + label +
      '</span><input type="date" aria-label="' + label + '" value="' + esc(f[key]) +
      '" onchange="setAssessmentHistoryFilter(\'' + key + '\',this.value)"></label>';

    return '<section class="section panel assessment-attempt-history-panel" data-assessment-attempt-history>' +
      '<div class="section-head attempt-history-header"><div><span class="eyebrow">Teacher reporting</span>' +
      '<h2>Assessment Attempt History</h2>' +
      '<p>All student assessment attempts, including work in progress, submitted answers, and marked results. Use the filters to narrow the records.</p></div>' +
      '<span class="attempt-history-count">' + filtered.length + ' of ' + all.length + ' attempts</span></div>' +
      '<div class="attempt-history-filters">' +
      '<label class="attempt-history-field attempt-history-search"><span>Search</span>' +
      '<input type="search" id="assessmentHistorySearch" aria-label="Search assessment attempts" ' +
      'placeholder="Student, Candidate ID, assessment…" value="' + esc(f.search) +
      '" oninput="setAssessmentHistoryFilter(\'search\',this.value)"></label>' +
      selector('Student', 'studentId', students, f) +
      selector('Assessment', 'assessmentId', assessments, f) +
      selector('Subject', 'subjectId', subjects, f) +
      selector('Status', 'status', statuses, f) +
      dateFilter('From date', 'fromDate') + dateFilter('To date', 'toDate') +
      '<button type="button" class="btn small" onclick="clearAssessmentHistoryFilters()" ' +
      (changed ? '' : 'disabled') + '>Clear filters</button></div>' +
      '<div class="table-wrap"><table class="data-table assessment-attempt-history-table">' +
      '<thead><tr><th>Student</th><th>Assessment</th><th>Subject</th><th>Started</th>' +
      '<th>Submitted</th><th>Status</th><th>Score / marking</th><th>Action</th></tr></thead><tbody>' +
      (visible.length ? visible.map(row).join('') :
        '<tr><td colspan="8"><div class="empty">' +
          (all.length ? 'No attempts match the selected filters.' : 'No assessment attempts have been recorded.') +
          '</div></td></tr>') +
      '</tbody></table></div>' +
      '<div class="assessment-pagination attempt-history-pagination"><span>Showing ' +
      (filtered.length ? first + 1 : 0) + '–' + Math.min(first + limit, filtered.length) +
      ' of ' + filtered.length + ' matching attempts</span>' +
      '<div><button class="btn small" type="button" onclick="setAssessmentHistoryPage(' +
      (f.page - 1) + ')" ' + (f.page === 1 ? 'disabled' : '') + '>‹ Previous</button>' +
      '<span class="page-pill">' + f.page + ' / ' + pages + '</span>' +
      '<button class="btn small" type="button" onclick="setAssessmentHistoryPage(' +
      (f.page + 1) + ')" ' + (f.page >= pages ? 'disabled' : '') + '>Next ›</button></div></div></section>';
  }

  window.setAssessmentHistoryFilter = function (field, value) {
    if (!fields.includes(field)) return;
    const f = uiState();
    const oldInput = field === 'search' && typeof document !== 'undefined'
      ? document.getElementById('assessmentHistorySearch') : null;
    const position = oldInput?.selectionStart;
    f[field] = String(value || '');
    f.page = 1;
    render();
    if (field === 'search' && typeof document !== 'undefined') {
      const input = document.getElementById('assessmentHistorySearch');
      if (input) {
        input.focus({ preventScroll: true });
        if (Number.isInteger(position) && typeof input.setSelectionRange === 'function') {
          input.setSelectionRange(position, position);
        }
      }
    }
  };
  window.clearAssessmentHistoryFilters = function () {
    state.assessmentUi.history = {
      search: '', studentId: '', assessmentId: '', subjectId: '',
      status: '', fromDate: '', toDate: '', page: 1
    };
    render();
  };
  window.setAssessmentHistoryPage = function (page) {
    uiState().page = Math.max(1, Number(page) || 1);
    render();
  };
  window.renderAssessments = function renderAssessmentsWithAttemptHistory() {
    const base = previous();
    if (!['teacher', 'admin'].includes(String(state.user?.role || ''))) return base;
    // The existing Marking Queue is last in the base Assessment page.
    return base + historySection();
  };
})();