/* Student Profile page redesign. Presentation-only override preserving existing save/password actions. */
(function () {
  'use strict';

  const baseRenderStudentProfile = window.renderStudentProfile;
  if (typeof baseRenderStudentProfile !== 'function') return;

  const safe = (value = '') => String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));

  function averageScore(student) {
    const scores = studentAttempts(student)
      .filter(attempt => attempt.marks != null && Number(attempt.maxMarks) > 0)
      .map(attempt => Math.round((Number(attempt.marks) / Number(attempt.maxMarks)) * 100))
      .filter(Number.isFinite);
    return scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : 0;
  }

  function completedAttempts(student) {
    return studentAttempts(student).filter(attempt => attempt.status !== 'in_progress').length;
  }

  function enrolledSubjectChips(student) {
    const subjects = (student.enrolledSubjectIds || []).map(getSubject).filter(Boolean);
    if (!subjects.length) return '<div class="student-profile-empty-subjects">No approved subjects yet.</div>';
    return `<div class="student-profile-subject-chips">${subjects.map(subject => `<button type="button" onclick="openSubject('${safe(subject.id)}')"><span>${safe(subject.code)}</span><strong>${safe(subject.name)}</strong></button>`).join('')}</div>`;
  }

  window.renderStudentProfile = function renderStudentProfileRedesign() {
    const student = currentStudent();
    if (!student) return baseRenderStudentProfile();

    const attempts = studentAttempts(student);
    const enrolledCount = (student.enrolledSubjectIds || []).length;
    const average = averageScore(student);
    const completed = completedAttempts(student);
    const avatar = typeof initials === 'function' ? initials(student.name || 'Student') : String(student.name || 'S').slice(0, 1).toUpperCase();

    return `<div class="student-profile-page">
      <section class="student-profile-heading">
        <div>
          <span class="eyebrow">Student account</span>
          <h1>Profile</h1>
          <p>Manage your contact details, learning account and security settings.</p>
        </div>
        <div class="student-profile-heading-badge"><span>Candidate ID</span><strong>${safe(student.crn)}</strong></div>
      </section>

      <section class="student-profile-summary-grid">
        <article class="panel student-profile-identity-card">
          <div class="student-profile-identity-top">
            <div class="student-profile-avatar">${safe(avatar)}</div>
            <div><span class="eyebrow">Student profile</span><h2>${safe(student.name)}</h2><p>Candidate ID ${safe(student.crn)}</p><span class="status accepted">${safe(student.status || 'Active')}</span></div>
          </div>
          <div class="student-profile-contact-list">
            <div><span>Email address</span><strong>${safe(student.email || 'Not added')}</strong></div>
            <div><span>Phone number</span><strong>${safe(student.phone || 'Not added')}</strong></div>
          </div>
        </article>

        <article class="panel student-profile-overview-card">
          <span class="eyebrow">Learning overview</span>
          <h2>Your assessment activity</h2>
          <p class="muted">A quick summary of your current learning record.</p>
          <div class="student-profile-kpis">
            <div><span>▣</span><strong>${enrolledCount}</strong><small>Approved subjects</small></div>
            <div><span>▤</span><strong>${attempts.length}</strong><small>Total attempts</small></div>
            <div><span>✓</span><strong>${completed}</strong><small>Completed</small></div>
            <div><span>▥</span><strong>${average}%</strong><small>Average score</small></div>
          </div>
          <div class="student-profile-overview-actions"><button class="btn" type="button" onclick="nav('attempts')">View attempt history</button><button class="btn" type="button" onclick="nav('enrolment')">Manage enrolment</button></div>
        </article>
      </section>

      <section class="student-profile-main-grid">
        <section class="panel student-profile-form-card">
          <div class="student-profile-section-head"><div><span class="eyebrow">Personal information</span><h2>Contact details</h2><p>Keep these details current so your teacher can identify and contact you when needed.</p></div><span class="student-profile-section-icon">✎</span></div>
          <form class="student-profile-form" onsubmit="saveStudentProfile(event)">
            <div class="form-grid">
              <div class="field wide"><label>Full name</label><input id="spName" value="${safe(student.name)}" required></div>
              <div class="field"><label>Phone number</label><input id="spPhone" value="${safe(student.phone || '')}"></div>
              <div class="field"><label>Email address</label><input id="spEmail" type="email" value="${safe(student.email || '')}"></div>
              <div class="field wide"><label>Candidate ID</label><input value="${safe(student.crn)}" disabled><small>Your Candidate ID is managed by the teacher and cannot be changed here.</small></div>
            </div>
            <div class="student-profile-form-actions"><button class="btn primary" type="submit">Save changes</button></div>
          </form>
        </section>

        <aside class="panel student-profile-subjects-card">
          <div class="student-profile-section-head compact"><div><span class="eyebrow">Enrolment</span><h2>Approved subjects</h2><p>Subjects currently available in your account.</p></div><span class="student-profile-section-icon">▣</span></div>
          ${enrolledSubjectChips(student)}
          <button class="btn student-profile-enrolment-button" type="button" onclick="nav('enrolment')">Request another subject</button>
        </aside>
      </section>

      <section class="panel student-profile-security-card">
        <details class="student-profile-security-disclosure">
          <summary>
            <div class="student-profile-security-summary"><span class="student-profile-security-icon">⌾</span><div><span class="eyebrow">Security</span><strong>Password & account security</strong><small>Change your password only when needed.</small></div></div>
            <span class="student-profile-chevron" aria-hidden="true">⌄</span>
          </summary>
          <div class="student-profile-security-body">
            <div><h2>Change password</h2><p class="muted">Choose a private password with at least 8 characters. Never share it with anyone.</p></div>
            <form class="student-profile-password-form" onsubmit="changeStudentPassword(event)">
              <div class="form-grid">
                <div class="field"><label>New password</label><input id="spPassword" type="password" minlength="8" autocomplete="new-password" required></div>
                <div class="field"><label>Confirm password</label><input id="spPassword2" type="password" minlength="8" autocomplete="new-password" required></div>
              </div>
              <button class="btn" type="submit">Update password</button>
            </form>
          </div>
        </details>
      </section>
    </div>`;
  };
})();
