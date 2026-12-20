/* MizanAssess student experience cleanup.
 * Keeps the assessment/security engines intact while simplifying the visible UI.
 */
(function () {
  const baseRenderAttemptDetail = renderAttemptDetail;
  const baseRenderStudentHome = renderStudentHome;
  const baseRenderTeacherHome = renderTeacherHome;

  function accountSummary(stu) {
    return `<div class="panel account-summary-panel">
      <span class="eyebrow">Account overview</span>
      <h2>Your assessment account</h2>
      <p class="muted">A quick summary of your active learning record.</p>
      <div class="kpi-strip compact-kpis">
        <div class="metric"><span>Approved subjects</span><strong>${stu.enrolledSubjectIds.length}</strong></div>
        <div class="metric"><span>assessment attempts</span><strong>${studentAttempts(stu).length}</strong></div>
      </div>
    </div>`;
  }

  function studentSecuritySettings() {
    return `<section class="section panel settings-panel">
      <details class="settings-disclosure">
        <summary>
          <div><span class="eyebrow">Settings</span><strong>Security & account settings</strong><small>Change your password only when you need to.</small></div>
          <span class="settings-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="settings-body">
          <h2>Change password</h2>
          <p class="muted">Choose a private password with at least 8 characters.</p>
          <form class="settings-form" onsubmit="changeStudentPassword(event)">
            <div class="form-grid">
              <div class="field"><label>New password</label><input id="spPassword" type="password" minlength="8" autocomplete="new-password" required></div>
              <div class="field"><label>Confirm password</label><input id="spPassword2" type="password" minlength="8" autocomplete="new-password" required></div>
            </div>
            <button class="btn" type="submit">Update password</button>
          </form>
        </div>
      </details>
    </section>`;
  }

  renderProfileOnboarding = function () {
    const stu=currentStudent();
    return `<main class="password-setup-page"><section class="password-setup-card"><h1>Set up your profile</h1><form id="onProfileForm" onsubmit="completeProfileOnboarding(event)"><div class="field"><label>Full name</label><input id="onName" value="${h(stu.name)}" required></div><div class="field"><label>Phone (optional)</label><input id="onPhone" value="${h(stu.phone||'')}"></div><div class="field"><label>Email (optional)</label><input id="onEmail" type="email" value="${h(stu.email||'')}"></div></form><button class="btn primary" type="submit" form="onProfileForm">Save profile</button></section></main>`;
  };
  

  renderStudentProfile = function () {
    const stu = currentStudent();
    return `${pageHead('My account', 'Profile', 'Keep your contact details up to date.')}
      <section class="grid two">
        <div class="panel"><div class="profile-head"><div class="profile-avatar">${initials(stu.name)}</div><div><h2>${h(stu.name)}</h2><p class="muted">Candidate ID ${h(stu.crn)}</p></div></div>
          <form class="profile-form" onsubmit="saveStudentProfile(event)"><div class="form-grid">
            <div class="field wide"><label>Name</label><input id="spName" value="${h(stu.name)}" required></div>
            <div class="field"><label>Phone No.</label><input id="spPhone" value="${h(stu.phone || '')}"></div>
            <div class="field"><label>Email Address</label><input id="spEmail" type="email" value="${h(stu.email || '')}"></div>
            <div class="field wide"><label>Candidate ID</label><input value="${h(stu.crn)}" disabled></div>
          </div><button class="btn primary" type="submit">Save profile</button></form>
        </div>
        ${accountSummary(stu)}
      </section>
      ${studentSecuritySettings()}`;
  };

  renderTeacherProfile = function () {
    const t = data.teacherAccount;
    return `${pageHead('Teacher account', 'Profile', `Teacher ID ${t.id}`)}
      <section class="grid two">
        <div class="panel"><div class="profile-head"><div class="profile-avatar">${initials(t.name)}</div><div><h2>${h(t.name)}</h2><p class="muted">${h(t.id)}</p></div></div>
          <form class="profile-form" onsubmit="saveTeacherProfile(event)"><div class="form-grid">
            <div class="field wide"><label>Teacher ID</label><input value="${h(t.id)}" disabled></div>
            <div class="field wide"><label>Name</label><input id="tpName" value="${h(t.name)}" required></div>
            <div class="field"><label>Phone No.</label><input id="tpPhone" value="${h(t.phone || '')}"></div>
            <div class="field"><label>Email Address</label><input id="tpEmail" type="email" value="${h(t.email || '')}"></div>
          </div><button class="btn primary" type="submit">Save profile</button></form>
        </div>
        <div class="panel account-summary-panel"><span class="eyebrow">Teacher overview</span><h2>Account activity</h2><div class="kpi-strip compact-kpis"><div class="metric"><span>Students</span><strong>${data.students.length}</strong></div><div class="metric"><span>Pending requests</span><strong>${data.enrolmentRequests.filter(r => r.status === 'Pending').length}</strong></div><div class="metric"><span>assessment attempts</span><strong>${data.attempts.length}</strong></div></div><div class="actions"><button class="btn" onclick="nav('students')">Open Student Management</button></div></div>
      </section>
      <section class="section panel settings-panel"><details class="settings-disclosure"><summary><div><span class="eyebrow">Settings</span><strong>Security & account settings</strong><small>Password controls are kept out of the main profile view.</small></div><span class="settings-chevron" aria-hidden="true">⌄</span></summary><div class="settings-body"><h2>Change password</h2><form class="settings-form" onsubmit="changeTeacherPassword(event)"><div class="form-grid"><div class="field"><label>New password</label><input id="tpPassword" type="password" minlength="6" autocomplete="new-password" required></div><div class="field"><label>Confirm password</label><input id="tpPassword2" type="password" minlength="6" autocomplete="new-password" required></div></div><button class="btn" type="submit">Update password</button></form></div></details></section>`;
  };

  renderTeacherStudentProfile = function () {
    const s = getStudent(state.selectedStudentId);
    const ats = studentAttempts(s);
    const requests = data.enrolmentRequests.filter(r => r.studentId === s.id);
    return `${pageHead('Student profile', s.name, `Candidate ID ${s.crn}`, `<button class="btn" onclick="openStudentForm('${s.id}')">Edit student</button>`)}
      <section class="grid two"><div class="panel"><div class="profile-head"><div class="profile-avatar">${initials(s.name)}</div><div><h2>${h(s.name)}</h2><p class="muted">Candidate ID ${h(s.crn)}</p></div></div><p><strong>Contact email</strong><br>${h(s.email || '—')}</p><p><strong>Phone</strong><br>${h(s.phone || '—')}</p><p><strong>Status</strong><br>${h(s.status)}</p><p><strong>Approved subjects</strong></p><div class="chapter-checks">${s.enrolledSubjectIds.map(id => { const sub = getSubject(id); return `<span class="chapter-check selected">${h(sub.code)}</span>`; }).join('')}</div><p class="muted privacy-note">Password management remains with the student; teachers cannot view or edit passwords.</p></div><div class="panel ai-box"><span class="eyebrow">AI student summary</span><h3>Performance overview</h3><p>${h(data.performance[s.id]?.summary || 'Insufficient assessment attempt history for a summary.')}</p></div></section>
      <section class="section panel"><div class="section-head"><h2>assessment attempts</h2><span>${ats.length} recorded</span></div>${ats.length ? ats.map(a => `<button class="attempt-card attempt-link" onclick="openTeacherAttempt('${a.id}')"><div class="section-head"><div><strong>${h(getAssessment(a.assessmentId)?.title || a.assessmentTitle || a.assessmentId)}</strong><p>${h(getSubject(getAssessment(a.assessmentId)?.subjectId || a.subjectId)?.code || '')} · ${fmt(a.submittedAt || a.startedAt)}</p></div><span class="score">${a.marks == null ? h(titleCase(a.status)) : `${a.marks}/${a.maxMarks}`}</span></div><p>${h(a.examinerComment)}</p></button>`).join('') : '<div class="empty">No assessment attempts recorded.</div>'}</section>
      <section class="section panel"><div class="section-head"><h2>Enrolment history</h2></div>${requests.length ? renderRequestRows(requests, true) : '<div class="empty">No enrolment requests.</div>'}</section>`;
  };

  renderStudentHome = function () {
    return baseRenderStudentHome().replace(/<p class="muted">Your profile also contains[\s\S]*?<\/p>/, '');
  };

  renderTeacherHome = function () {
    return baseRenderTeacherHome().replace('Open a student to inspect subjects, prior external history and assessment attempts.', 'Open a student to inspect subjects, enrolment and assessment attempts.');
  };

  renderAttemptDetail = function (payload, viewer) {
    let markup = baseRenderAttemptDetail(payload, viewer);

    // PDF export is intentionally removed from the active student UI.
    markup = markup.replace('<button class="btn" onclick="printAttemptHistoryPdf()">Print / Save PDF</button>', '');

    if (viewer !== 'student' || !payload?.attempt) return markup;

    const attempt = payload.attempt;
    const requestButton = '<button class="btn" type="button" onclick="requestTeacherReassessment()">Request teacher reassessment</button>';
    markup = markup.replace(requestButton, '');

    if (attempt.status === 'marked' && attempt.finalMarkSource === 'ai' && attempt.reassessmentStatus !== 'pending') {
      markup += `<section class="section panel reassessment-footer"><div><span class="eyebrow">Reassessment</span><h2>Need a teacher to review the AI marking?</h2><p class="muted">Request a teacher reassessment only when you believe the final AI-marked result needs a second review.</p></div><button class="btn" type="button" onclick="requestTeacherReassessment()">Request teacher reassessment</button></section>`;
    } else if (attempt.status === 'marked' && attempt.finalMarkSource === 'ai' && attempt.reassessmentStatus === 'pending') {
      markup += '<section class="section panel reassessment-footer"><div><span class="eyebrow">Reassessment</span><h2>Teacher reassessment requested</h2><p class="muted">Your request is in the teacher action queue. The current result remains final until a reassessed result is published.</p></div><span class="status pending">Pending</span></section>';
    }

    return markup;
  };
})();
