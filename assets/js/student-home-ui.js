/* Minimal Student Home for laptop/tablet. Uses existing LMS data/actions; no overall AI summary. */
(function () {
  'use strict';
  const baseRenderStudentHome = window.renderStudentHome;
  if (typeof baseRenderStudentHome !== 'function') return;
  const safe=(v='')=>String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));

  function upcomingAssessments(student){
    const enrolled=new Set(student.enrolledSubjectIds||[]), now=Date.now();
    return (data.assessments||[]).filter(a=>{
      if(!enrolled.has(a.subjectId)||a.status==='draft'||a.status==='archived')return false;
      const deadline=new Date(a.deadlineAt||0).getTime(), status=assessmentStatus(a);
      return deadline>=now&&['Not announced','Upcoming','Open'].includes(status);
    }).sort((a,b)=>new Date(a.releaseAt||a.announcementAt||0)-new Date(b.releaseAt||b.announcementAt||0));
  }

  function upcomingRow(a){
    const subject=getSubject(a.subjectId), status=assessmentStatus(a);
    return `<button class="student-min-upcoming-row" type="button" onclick="state.selectedSubjectId='${safe(a.subjectId)}';nav('subject')">
      <span class="student-min-row-icon">▤</span><span class="student-min-row-copy"><strong>${safe(subject?.code||'Assessment')} — ${safe(a.title)}</strong><small>${safe(fmt(a.releaseAt||a.announcementAt))}${a.durationMinutes||a.duration?` · ${safe(a.durationMinutes||a.duration)} min`:''}</small></span><span class="status ${assessmentStatusClass(a)}">${safe(status)}</span>
    </button>`;
  }

  window.renderStudentHome=function renderMinimalStudentHome(){
    let student; try{student=currentStudent()}catch(_){return baseRenderStudentHome()}
    if(!student)return baseRenderStudentHome();
    const firstName=safe((student.name||'Student').split(/\s+/)[0]), upcoming=upcomingAssessments(student);
    return `<div class="student-min-home">
      <section class="student-min-welcome"><span>Good to see you,</span><h1>${firstName} <span aria-hidden="true">👋</span></h1><p>Keep learning, keep growing!</p><i></i></section>
      <section class="student-min-actions" aria-label="Quick actions">
        <button class="student-min-action green" type="button" onclick="nav('subjects')"><span class="student-min-action-icon">▣</span><span><strong>View Subjects</strong><small>Access subjects, progress and enrolment</small></span><b>→</b></button>
        <button class="student-min-action blue" type="button" onclick="nav('attempts')"><span class="student-min-action-icon">▤</span><span><strong>My Attempts</strong><small>View submitted assessments</small></span><b>→</b></button>
        <button class="student-min-action gold" type="button" onclick="document.querySelector('.student-min-upcoming')?.scrollIntoView({behavior:'smooth',block:'start'})"><span class="student-min-action-icon">◷</span><span><strong>Upcoming</strong><small>See your next assessments</small></span><b>→</b></button>
      </section>
      <section class="student-min-upcoming"><div class="student-min-section-head"><h2>Upcoming Assessments</h2><button type="button" onclick="nav('attempts')">View all →</button></div>
        <div class="student-min-upcoming-list">${upcoming.length?upcoming.slice(0,4).map(upcomingRow).join(''):'<div class="student-min-empty"><strong>You’re all caught up.</strong><span>No upcoming assessments are scheduled right now.</span></div>'}</div>
      </section>
    </div>`;
  };
})();