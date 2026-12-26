/* MizanAssess student management redesign. */
(function () {
  'use strict';

  const baseRenderRoute = typeof renderRoute === 'function' ? renderRoute : null;
  const baseRenderModal = typeof renderModal === 'function' ? renderModal : null;

  if (!state.studentManager) state.studentManager = { search:'', status:'', subjectId:'', page:1, pageSize:10, profileTab:'overview' };

  function esc(value){ return typeof h === 'function' ? h(value) : String(value ?? ''); }
  function studentAttemptsFor(student){ return typeof studentAttempts === 'function' ? studentAttempts(student) : (data.attempts||[]).filter(a=>a.studentId===student.id); }
  function activeSubjects(student){ return (student.enrolledSubjectIds||[]).map(getSubject).filter(Boolean); }
  function statusClass(status){ return String(status||'').toLowerCase()==='active'?'accepted':'rejected'; }
  function pct(attempt){ if(attempt?.marks==null || !attempt.maxMarks) return null; return Math.round(Number(attempt.marks)/Number(attempt.maxMarks)*100); }

  function filteredStudents(){
    const f=state.studentManager, q=String(f.search||'').trim().toLowerCase();
    return (data.students||[]).filter(student=>{
      const matchesSearch=!q || `${student.crn||''} ${student.name||''} ${student.email||''} ${student.phone||''}`.toLowerCase().includes(q);
      const matchesStatus=!f.status || String(student.status||'')===f.status;
      const matchesSubject=!f.subjectId || (student.enrolledSubjectIds||[]).includes(f.subjectId);
      return matchesSearch && matchesStatus && matchesSubject;
    });
  }

  window.updateStudentManagerSearch=function(value){ state.studentManager.search=value; state.studentManager.page=1; render(); };
  window.updateStudentManagerStatus=function(value){ state.studentManager.status=value; state.studentManager.page=1; render(); };
  window.updateStudentManagerSubject=function(value){ state.studentManager.subjectId=value; state.studentManager.page=1; render(); };
  window.setStudentManagerPage=function(page){ state.studentManager.page=Math.max(1,Number(page)||1); render(); };
  window.setStudentProfileTab=function(tab){ state.studentManager.profileTab=tab; render(); };
  window.openStudentEditor=function(id){ if(typeof openStudentForm==='function') openStudentForm(id); };
  window.openStudentViewer=function(id){ if(typeof openStudent==='function') openStudent(id); };

  function renderStudentManagementRedesign(){
    const f=state.studentManager, rows=filteredStudents();
    const totalPages=Math.max(1,Math.ceil(rows.length/f.pageSize));
    if(f.page>totalPages)f.page=totalPages;
    const start=(f.page-1)*f.pageSize, visible=rows.slice(start,start+f.pageSize);
    const subjectOptions=(data.subjects||[]).filter(s=>s.active!==false).map(s=>`<option value="${s.id}" ${f.subjectId===s.id?'selected':''}>${esc(s.code)} — ${esc(s.name)}</option>`).join('');
    const body=visible.map(student=>{
      const attempts=studentAttemptsFor(student);
      return `<tr><td><strong>${esc(student.crn)}</strong></td><td><div class="sm-student-cell"><span class="sm-avatar">${esc(initials(student.name||'S'))}</span><span><strong>${esc(student.name)}</strong><small>${esc(student.phone||'No phone')}</small></span></div></td><td>${esc(student.email||'—')}</td><td>${activeSubjects(student).length}</td><td>${attempts.length}</td><td><span class="status ${statusClass(student.status)}">${esc(student.status||'Active')}</span></td><td class="sm-actions"><button class="btn small" onclick="openStudentViewer('${student.id}')">View</button><button class="btn small" onclick="openStudentEditor('${student.id}')">Edit</button></td></tr>`;
    }).join('');
    const from=rows.length?start+1:0, to=Math.min(start+f.pageSize,rows.length);
    return `${pageHead('Student management','Students','Create Candidate ID-based assessment accounts, edit identity/contact fields and open individual academic profiles.',`<button class="btn primary" onclick="openStudentForm()">New student</button>`)}
      <section class="panel sm-workspace">
        <div class="sm-toolbar"><div class="sm-search"><input aria-label="Search students" placeholder="Search by Candidate ID, name, email or phone…" value="${esc(f.search)}" oninput="updateStudentManagerSearch(this.value)"></div><select onchange="updateStudentManagerStatus(this.value)"><option value="">All status</option><option value="Active" ${f.status==='Active'?'selected':''}>Active</option><option value="Inactive" ${f.status==='Inactive'?'selected':''}>Inactive</option></select><select onchange="updateStudentManagerSubject(this.value)"><option value="">All subjects</option>${subjectOptions}</select></div>
        <div class="table-wrap"><table class="data-table sm-table"><thead><tr><th>Candidate ID</th><th>Student</th><th>Email</th><th>Subjects</th><th>Attempts</th><th>Status</th><th>Actions</th></tr></thead><tbody>${body||'<tr><td colspan="7"><div class="empty">No students match these filters.</div></td></tr>'}</tbody></table></div>
        <div class="sm-table-footer"><span>Showing ${from} to ${to} of ${rows.length} students</span><div class="sm-pagination"><button class="btn small" ${f.page<=1?'disabled':''} onclick="setStudentManagerPage(${f.page-1})">‹</button><span>${f.page}</span><button class="btn small" ${f.page>=totalPages?'disabled':''} onclick="setStudentManagerPage(${f.page+1})">›</button></div></div>
        <p class="muted privacy-note">Student passwords are never visible or editable from the Teacher Portal.</p>
      </section>`;
  }

  function renderStudentProfileRedesign(){
    const student=getStudent(state.selectedStudentId); if(!student)return'<div class="empty">Student not found.</div>';
    const attempts=studentAttemptsFor(student).slice().sort((a,b)=>new Date(b.submittedAt||b.startedAt||0)-new Date(a.submittedAt||a.startedAt||0));
    const completed=attempts.filter(a=>['submitted','marked','released','completed','review'].includes(String(a.status||'').toLowerCase()));
    const scored=completed.filter(a=>pct(a)!=null), average=scored.length?Math.round(scored.reduce((sum,a)=>sum+pct(a),0)/scored.length):null;
    const tab=state.studentManager.profileTab||'overview';
    const profileMeta=`<div class="sm-profile-card"><div class="sm-profile-avatar">${esc(initials(student.name||'S'))}</div><h2>${esc(student.name)}</h2><span class="status ${statusClass(student.status)}">${esc(student.status||'Active')}</span><dl><dt>Candidate ID</dt><dd>${esc(student.crn)}</dd><dt>Email</dt><dd>${esc(student.email||'—')}</dd><dt>Phone</dt><dd>${esc(student.phone||'—')}</dd><dt>Joined on</dt><dd>${esc(student.createdAt?fmt(student.createdAt):'—')}</dd></dl><div class="sm-profile-actions"><button class="btn" onclick="openStudentEditor('${student.id}')">Edit student</button></div></div>`;
    const recent=attempts.slice(0,6).map(a=>{const assessment=getAssessment(a.assessmentId), subject=getSubject(assessment?.subjectId||a.subjectId);return `<tr><td><strong>${esc(assessment?.title||a.assessmentTitle||'Assessment')}</strong></td><td>${esc(subject?.code||'—')}</td><td>${esc(a.startedAt?fmt(a.startedAt):'—')}</td><td>${esc(a.submittedAt?fmt(a.submittedAt):'—')}</td><td>${pct(a)==null?'—':pct(a)+'%'}</td><td><span class="status ${String(a.status||'').toLowerCase()==='in_progress'?'pending':'accepted'}">${esc(titleCase(a.status||'Not started'))}</span></td><td><button class="btn small" type="button" onclick="openTeacherAttempt('${esc(a.id)}')">${['submitted','review','marked'].includes(String(a.status||'').toLowerCase())?'View / examiner report':'View attempt'}</button></td></tr>`}).join('');
    let tabContent='';
    if(tab==='overview') tabContent=`<div class="sm-kpis"><div><span>Enrolled subjects</span><strong>${activeSubjects(student).length}</strong></div><div><span>Total attempts</span><strong>${attempts.length}</strong></div><div><span>Assessments completed</span><strong>${completed.length}</strong></div><div><span>Average score</span><strong>${average==null?'—':average+'%'}</strong></div></div><div class="sm-profile-section"><div class="section-head"><div><h3>Recent assessments</h3><p>Latest LMS assessment activity for this student.</p></div></div><div class="table-wrap"><table class="data-table"><thead><tr><th>Title</th><th>Subject</th><th>Opened</th><th>Completed</th><th>Score</th><th>Status</th><th>Open</th></tr></thead><tbody>${recent||'<tr><td colspan="7"><div class="empty">No assessments yet.</div></td></tr>'}</tbody></table></div></div>`;
    else if(tab==='enrolments') tabContent=`<div class="sm-profile-section"><h3>Enrolments</h3>${activeSubjects(student).length?activeSubjects(student).map(s=>`<div class="row"><span><strong>${esc(s.code)}</strong><small>${esc(s.name)}</small></span><span></span><span></span><span class="status accepted">Enrolled</span></div>`).join(''):'<div class="empty">No approved subjects.</div>'}</div>`;
    else tabContent=`<div class="sm-profile-section"><h3>${tab==='attempts'?'Attempts':'Results'}</h3>${attempts.length?attempts.map(a=>`<div class="attempt-card"><div class="section-head"><div><strong>${esc(getAssessment(a.assessmentId)?.title||a.assessmentTitle||'Assessment')}</strong><p>${esc(fmt(a.submittedAt||a.startedAt))}</p></div><span class="score">${pct(a)==null?esc(titleCase(a.status||'')):pct(a)+'%'}</span><button class="btn small" type="button" onclick="openTeacherAttempt('${esc(a.id)}')">${['submitted','review','marked'].includes(String(a.status||'').toLowerCase())?'View / examiner report':'View attempt'}</button></div></div>`).join(''):'<div class="empty">No attempt history.</div>'}</div>`;
    return `<div class="sm-profile-page"><button class="sm-back" onclick="nav('students')">← Back to students</button><div class="sm-profile-grid">${profileMeta}<section class="panel sm-profile-main"><div class="sm-tabs"><button class="${tab==='overview'?'active':''}" onclick="setStudentProfileTab('overview')">Overview</button><button class="${tab==='enrolments'?'active':''}" onclick="setStudentProfileTab('enrolments')">Enrolments</button><button class="${tab==='attempts'?'active':''}" onclick="setStudentProfileTab('attempts')">Attempts</button><button class="${tab==='results'?'active':''}" onclick="setStudentProfileTab('results')">Results</button></div>${tabContent}</section></div></div>`;
  }

  function renderStudentModalRedesign(){
    const s=state.editStudentId?getStudent(state.editStudentId):null;
    const levelOptions=(data.academicLevels||[]).filter(l=>l.active!==false).map(l=>`<option value="${l.id}">${esc(l.code)} — ${esc(l.name)}</option>`).join('');
    return `<div class="modal-backdrop" onclick="state.modal=null;render()"><div class="modal sm-student-modal" onclick="event.stopPropagation()"><div class="sm-modal-head"><div><span class="eyebrow">Student management</span><h2>${s?'Edit student':'Create student account'}</h2></div><button type="button" class="sm-close" onclick="state.modal=null;render()">×</button></div><form id="studentForm"><div class="form-grid"><div class="field"><label>Candidate ID${s?'':' (manual)'}</label><input id="sfCrn" inputmode="text" value="${esc(s?.crn||'')}" ${s?'disabled':''} required></div><div class="field"><label>Full name</label><input id="sfName" value="${esc(s?.name||'')}" required></div><div class="field"><label>Phone</label><input id="sfPhone" value="${esc(s?.phone||'')}"></div><div class="field"><label>Email address</label><input id="sfEmail" type="email" value="${esc(s?.email||'')}"></div><div class="field"><label>Preferred academic level</label><select id="sfLevel"><option value="">Select level</option>${levelOptions}</select></div><div class="field"><label>Status</label><select id="sfStatus"><option ${s?.status==='Active'?'selected':''}>Active</option><option ${s?.status==='Inactive'?'selected':''}>Inactive</option></select></div></div><div class="sm-info-note">${s?'Teachers can update profile information, but student passwords remain private.':'A unique one-time password will be generated. The student must replace it and complete their profile on first sign in.'}</div><div class="modal-actions"><button type="button" class="btn" onclick="state.modal=null;render()">Cancel</button><button class="btn primary" type="submit">${s?'Save changes':'Create account'}</button></div></form></div></div>`;
  }

  if(baseRenderRoute){
    renderRoute=function renderRouteWithStudentManagement(){
      if(state.user?.role!=='student' && state.route==='students')return renderStudentManagementRedesign();
      if(state.user?.role!=='student' && state.route==='student-detail')return renderStudentProfileRedesign();
      return baseRenderRoute();
    };
  }

  if(baseRenderModal){
    renderModal=function renderModalWithStudentManagement(){
      if(state.modal==='student-form')return renderStudentModalRedesign();
      return baseRenderModal();
    };
  }
})();
