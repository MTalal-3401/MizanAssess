/* Permanent account deletion UI. Destructive work is performed only by the authenticated Edge Function. */
(function(){
  'use strict';
  const baseStudentProfile=typeof renderStudentProfile==='function'?renderStudentProfile:null;
  const baseRenderRoute=typeof renderRoute==='function'?renderRoute:null;
  const baseRenderModal=typeof renderModal==='function'?renderModal:null;
  if(!baseRenderRoute||!baseRenderModal)return;

  state.accountDeletion=state.accountDeletion||{studentRequest:undefined,teacherRequests:undefined,loadingStudent:false,loadingTeacher:false,dialog:null,busy:false};
  const safe=v=>typeof h==='function'?h(v):String(v??'');

  async function invoke(body){
    if(!window.supabaseClient)throw new Error('The account service is unavailable.');
    const {data,error}=await window.supabaseClient.functions.invoke('manage-student-deletion',{body});
    if(error)throw new Error(error.message||'The request could not be completed.');
    if(data?.error)throw new Error(data.error);
    return data;
  }

  function loadStudentRequest(){
    const ui=state.accountDeletion;if(ui.loadingStudent||ui.studentRequest!==undefined)return;
    ui.loadingStudent=true;
    invoke({action:'status'}).then(r=>{ui.studentRequest=r.request||null}).catch(()=>{ui.studentRequest=null}).finally(()=>{ui.loadingStudent=false;render()});
  }
  function loadTeacherRequests(force=false){
    const ui=state.accountDeletion;if(ui.loadingTeacher||(!force&&ui.teacherRequests!==undefined))return;
    ui.loadingTeacher=true;
    invoke({action:'list'}).then(r=>{ui.teacherRequests=r.requests||[]}).catch(()=>{ui.teacherRequests=[]}).finally(()=>{ui.loadingTeacher=false;render()});
  }

  window.openStudentDeletionRequest=function(){state.accountDeletion.dialog={kind:'student-request'};render()};
  window.cancelStudentDeletionRequest=async function(){
    try{await invoke({action:'cancel'});state.accountDeletion.studentRequest=null;toast('Deletion request cancelled.');render()}catch(e){toast(e.message)}
  };
  window.submitStudentDeletionRequest=async function(){
    if(state.accountDeletion.busy)return;state.accountDeletion.busy=true;render();
    try{const r=await invoke({action:'request'});state.accountDeletion.studentRequest=r.request;state.accountDeletion.dialog=null;toast('Deletion request sent to your teacher.');render()}catch(e){toast(e.message)}finally{state.accountDeletion.busy=false}
  };
  window.declineDeletionRequest=async function(id){
    try{await invoke({action:'decline',requestId:Number(id)});toast('Deletion request declined.');loadTeacherRequests(true)}catch(e){toast(e.message)}
  };
  window.openTeacherDeleteStudent=function(studentId,requestId){
    const student=getStudent(studentId);if(!student)return;
    state.accountDeletion.dialog={kind:'teacher-delete',studentId,requestId:requestId||null,name:student.name,crn:student.crn};render();
  };
  window.confirmPermanentStudentDeletion=async function(){
    const d=state.accountDeletion.dialog;if(!d||d.kind!=='teacher-delete'||state.accountDeletion.busy)return;
    const entered=document.querySelector('#deleteStudentCrn')?.value?.trim()||'';
    if(entered!==String(d.crn))return toast('Enter the student Candidate ID exactly to confirm.');
    state.accountDeletion.busy=true;render();
    try{
      await invoke({action:'delete',studentId:getStudent(d.studentId)?.userId||String(d.studentId).replace(/^stu-/,''),requestId:d.requestId?Number(d.requestId):undefined,confirmationCrn:entered});
      state.accountDeletion.dialog=null;state.accountDeletion.teacherRequests=undefined;
      if(window.MAM_SUPABASE?.listStudents){const students=await window.MAM_SUPABASE.listStudents();data.students.splice(0,data.students.length,...students)}
      if(typeof refreshEnrolmentData==='function')await refreshEnrolmentData();
      if(typeof refreshAssessmentData==='function')await refreshAssessmentData();
      state.selectedStudentId=null;state.route='students';toast('Student profile permanently deleted and academic history anonymised.');render();
    }catch(e){toast(e.message)}finally{state.accountDeletion.busy=false}
  };
  window.closeDeletionDialog=function(){if(!state.accountDeletion.busy){state.accountDeletion.dialog=null;render()}};

  function studentPanel(){
    loadStudentRequest();const req=state.accountDeletion.studentRequest;
    if(req?.status==='pending')return `<section class="panel account-deletion-card pending"><div><span class="eyebrow">Account closure</span><h2>Deletion request pending</h2><p>Your teacher has received your request. Your account remains active until the request is approved.</p></div><button class="btn" onclick="cancelStudentDeletionRequest()">Cancel request</button></section>`;
    return `<section class="panel account-deletion-card danger-zone"><div><span class="eyebrow">Leaving the programme</span><h2>Request permanent account deletion</h2><p>Use this only if you are leaving MizanAssess and do not intend to continue. After teacher approval, your login and personal information will be permanently removed. Historical academic results may remain only in anonymous form and cannot be linked back to you.</p>${req?.status==='rejected'?'<small>Your previous request was declined. You may submit a new request if needed.</small>':''}</div><button class="btn danger" onclick="openStudentDeletionRequest()">Request deletion</button></section>`;
  }

  if(baseStudentProfile){renderStudentProfile=function(){return baseStudentProfile()+studentPanel()}}

  function teacherRequestsPanel(){
    loadTeacherRequests();const rows=state.accountDeletion.teacherRequests;
    if(rows===undefined)return `<section class="section panel deletion-request-panel"><div class="section-head"><div><span class="eyebrow">Account closure</span><h2>Profile deletion requests</h2><p>Loading requests…</p></div></div></section>`;
    const pending=rows.filter(r=>r.status==='pending');
    return `<section class="section panel deletion-request-panel"><div class="section-head"><div><span class="eyebrow">Account closure</span><h2>Profile deletion requests</h2><p>Students leaving the programme can request permanent deletion. Approval irreversibly anonymises retained academic history.</p></div><span>${pending.length} pending</span></div>${pending.length?`<div class="list">${pending.map(r=>`<div class="row deletion-request-row"><span><strong>${safe(r.studentName)}</strong><small>Candidate ID ${safe(r.crn)} · Requested ${safe(typeof fmt==='function'?fmt(r.requestedAt):r.requestedAt)}</small></span><span class="status pending">Pending</span><span class="deletion-request-actions"><button class="btn small" onclick="openTeacherDeleteStudent('stu-${safe(r.studentId)}','${safe(r.id)}')">Approve deletion</button><button class="btn small danger" onclick="declineDeletionRequest('${safe(r.id)}')">Decline</button></span></div>`).join('')}</div>`:'<div class="empty">No profile deletion requests are pending.</div>'}</section>`;
  }

  function teacherDeletePanel(){
    const student=getStudent(state.selectedStudentId);if(!student)return'';
    return `<section class="panel account-deletion-card danger-zone teacher-delete-zone"><div><span class="eyebrow">Account controls</span><h2>Permanently delete student profile</h2><p>This removes the student's login and identifying profile data. Historical marks and academic statistics are transferred to an irreversible anonymous identity. The original student cannot later be linked to that anonymous record.</p></div><button class="btn danger" onclick="openTeacherDeleteStudent('${safe(student.id)}')">Delete profile</button></section>`;
  }

  renderRoute=function(){
    const html=baseRenderRoute();
    if(state.user?.role!=='student'&&state.route==='requests')return html+teacherRequestsPanel();
    if(state.user?.role!=='student'&&state.route==='student-detail')return html+teacherDeletePanel();
    return html;
  };

  renderModal=function(){
    const d=state.accountDeletion.dialog;if(!d)return baseRenderModal();
    if(d.kind==='student-request')return `<div class="modal-backdrop"><div class="modal deletion-confirm-modal" onclick="event.stopPropagation()"><span class="eyebrow">Permanent deletion request</span><h2>Request account deletion?</h2><p>Your account will not be deleted immediately. Your teacher must approve the request first.</p><div class="deletion-warning"><strong>After approval:</strong><br>Your login, name, Candidate ID, email, phone, uploaded answer files and potentially identifying answer text will be removed. Anonymous academic marks may remain for historical statistics, with no stored link back to you.</div><div class="modal-actions"><button class="btn" onclick="closeDeletionDialog()">Cancel</button><button class="btn danger" ${state.accountDeletion.busy?'disabled':''} onclick="submitStudentDeletionRequest()">Send request</button></div></div></div>`;
    return `<div class="modal-backdrop"><div class="modal deletion-confirm-modal" onclick="event.stopPropagation()"><span class="eyebrow">Irreversible action</span><h2>Permanently delete ${safe(d.name)}?</h2><p>The student's identity and login will be permanently removed. Historical academic results will survive only under a cryptographically random anonymous identity. MizanAssess will retain no old-ID to anonymous-ID mapping.</p><div class="deletion-warning"><strong>This cannot be undone.</strong><br>Future assignments and enrolments will be removed. Uploaded answer files, raw written answers and AI prose summaries will be deleted.</div><div class="field"><label>Type Candidate ID <strong>${safe(d.crn)}</strong> to confirm</label><input id="deleteStudentCrn" autocomplete="off" inputmode="numeric" placeholder="Enter Candidate ID"></div><div class="modal-actions"><button class="btn" onclick="closeDeletionDialog()" ${state.accountDeletion.busy?'disabled':''}>Cancel</button><button class="btn danger" onclick="confirmPermanentStudentDeletion()" ${state.accountDeletion.busy?'disabled':''}>${state.accountDeletion.busy?'Deleting…':'Permanently delete & anonymise'}</button></div></div></div>`;
  };
})();
