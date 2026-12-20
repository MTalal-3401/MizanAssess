/* Student Enrolment page redesign. Presentation-only override using existing request workflow. */
(function () {
  'use strict';

  const baseRenderStudentEnrolment = window.renderStudentEnrolment;
  if (typeof baseRenderStudentEnrolment !== 'function') return;

  const safe = (value = '') => String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));

  function renderApprovedSubject(subject) {
    return `<div class="enrolment-subject-row approved">
      <div class="enrolment-subject-icon">▣</div>
      <div class="enrolment-subject-copy"><strong>${safe(subject.code)}</strong><span>${safe(subject.name)}</span></div>
      <span class="status accepted">Enrolled</span>
    </div>`;
  }

  function renderAvailableSubject(subject, pending) {
    return `<div class="enrolment-subject-row available">
      <div class="enrolment-subject-copy"><strong>${safe(subject.code)}</strong><span>${safe(subject.name)}</span></div>
      ${pending ? '<span class="status pending">Pending</span>' : `<button class="btn primary small" onclick="requestEnrolment('${safe(subject.id)}')">Request</button>`}
    </div>`;
  }

  window.renderStudentEnrolment = function renderStudentEnrolmentRedesign() {
    let student;
    try { student = currentStudent(); } catch (_) { return baseRenderStudentEnrolment(); }
    if (!student) return baseRenderStudentEnrolment();

    const pendingIds = data.enrolmentRequests
      .filter(request => request.studentId === student.id && request.status === 'Pending')
      .map(request => request.subjectId);
    const pending = new Set(pendingIds);
    const approved = (student.enrolledSubjectIds || []).map(getSubject).filter(Boolean);
    const available = (data.subjects || []).filter(subject => subject.active !== false && !student.enrolledSubjectIds.includes(subject.id));

    return `<div class="student-enrolment-page">
      <section class="student-enrolment-hero">
        <div>
          <span class="eyebrow">Enrolment</span>
          <h1>Request a subject</h1>
          <p>Send a request to your teacher. Access is granted only after approval.</p>
        </div>
        <div class="student-enrolment-guidance">
          <div class="student-enrolment-guidance-icon">◆</div>
          <div><strong>Request the subjects you need to practise.</strong><span>Your teacher will review and approve your requests.</span></div>
        </div>
      </section>

      <section class="student-enrolment-grid">
        <article class="panel student-enrolment-card">
          <div class="student-enrolment-card-head">
            <div class="student-enrolment-card-icon">▣</div>
            <div><h2>Approved subjects</h2><p>Subjects that have been approved for your Candidate ID.</p></div>
          </div>
          ${approved.length ? `<div class="student-enrolment-list">${approved.map(renderApprovedSubject).join('')}</div>` : `<div class="student-enrolment-empty"><div class="student-enrolment-empty-icon">▭</div><strong>No approved subjects yet</strong><span>Once your teacher approves a subject, it will appear here.</span></div>`}
        </article>

        <article class="panel student-enrolment-card available-card">
          <div class="student-enrolment-card-head">
            <div class="student-enrolment-card-icon search">⌕</div>
            <div><h2>Available subjects</h2><p>Subjects you can request access to.</p></div>
          </div>
          ${available.length ? `<div class="student-enrolment-list">${available.map(subject => renderAvailableSubject(subject, pending.has(subject.id))).join('')}</div>` : `<div class="student-enrolment-empty compact"><strong>All configured subjects are already approved.</strong><span>You do not have any additional subjects to request right now.</span></div>`}
          <div class="student-enrolment-note"><div class="student-enrolment-note-icon">ⓘ</div><div><strong>Need another subject?</strong><span>If the subject you need is not listed, please contact your teacher.</span></div></div>
        </article>
      </section>
    </div>`;
  };
})();
