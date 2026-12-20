/* MizanAssess assessment builder redesign. */
(function(){
  'use strict';
  const baseRenderAssessmentBuilder=typeof renderAssessmentBuilder==='function'?renderAssessmentBuilder:null;
  if(!baseRenderAssessmentBuilder)return;

  state.assessmentBuilderUi=state.assessmentBuilderUi||{unitSearch:'',showQuestions:false};
  function esc(v){return typeof h==='function'?h(v):String(v??'')}
  function selectedQuestions(){return [...(state.builder?.selected||[])].map(getQuestion).filter(Boolean)}
  function selectedUnits(){return [...(state.builder?.chapterIds||[])].map(getChapter).filter(Boolean)}
  function eligibleStudents(subject){return data.students.filter(student=>student.status==='Active'&&student.enrolledSubjectIds.includes(subject.id))}
  function toggleSetting(key){state.builder[key]=!state.builder[key];render()}
  window.toggleAssessmentBuilderSetting=toggleSetting;
  window.showAssessmentBuilderQuestions=function(){state.assessmentBuilderUi.showQuestions=true;render()};

  renderAssessmentBuilder=function renderAssessmentBuilderRedesigned(){
    const subject=getSubject(state.builder.subjectId);
    if(!subject)return baseRenderAssessmentBuilder();
    const ui=state.assessmentBuilderUi;
    const units=data.chapters.filter(c=>c.subjectId===subject.id&&c.active!==false);
    const unitTerm=(ui.unitSearch||'').trim().toLowerCase();
    const visibleUnits=units.filter(c=>!unitTerm||`${c.number} ${c.code||''} ${c.name}`.toLowerCase().includes(unitTerm));
    const base=data.questions.filter(q=>q.subjectId===subject.id&&state.builder.chapterIds.has(q.chapterId)&&q.status==='Active');
    const term=(state.builder.search||'').trim().toLowerCase();
    const eligible=base.filter(q=>(!state.builder.type||q.type===state.builder.type)&&(!state.builder.difficulty||q.difficulty===state.builder.difficulty)&&(!term||`${q.id} ${q.title} ${q.text} ${q.scenario||''} ${q.source}`.toLowerCase().includes(term)));
    const selected=selectedQuestions();
    const students=eligibleStudents(subject);
    const concepts=[...new Set(base.map(q=>q.conceptName||q.concept?.name||'').filter(Boolean))].sort();
    const selectedMarks=selected.reduce((sum,q)=>sum+Number(q.marks||0),0);
    const unitOptions=visibleUnits.map(c=>`<button type="button" class="builder-unit-option ${state.builder.chapterIds.has(c.id)?'selected':''}" onclick="toggleChapter('${c.id}')"><span class="builder-check">${state.builder.chapterIds.has(c.id)?'✓':''}</span><span><strong>Unit ${esc(c.number)} · ${esc(c.name)}</strong>${c.code?`<small>${esc(c.code)}</small>`:''}</span></button>`).join('');
    const questionCards=ui.showQuestions?eligible.map(q=>renderQBCard(q,true)).join(''):'';
    const settings=[['shuffleQuestions','Shuffle questions','Randomize question order for each student'],['shuffleOptions','Shuffle options','Randomize option order in MCQs'],['oneQuestionPerPage','One question per page','Show one question at a time'],['showResults','Show results to students','Allow students to view results after completion']];
    const headerActions=`<div class="assessment-builder-preview-actions"><button class="btn" type="button" onclick="previewBuilderAssessment()">Preview as student</button><button id="saveAssessmentButton" class="btn primary" onclick="saveAssessmentLive()">Save assessment</button></div>`;
    return `${pageHead('Assessment builder',state.selectedAssessmentId?'Edit assessment':'New assessment','Schedule and publish one secure assessment. Students are assigned automatically from the selected subject.',headerActions)}
      <section class="assessment-builder-redesign">
        <div class="assessment-builder-main panel">
          <div class="field"><label>Assessment title *</label><input id="assessmentTitle" value="${esc(state.builder.title||'')}" maxlength="200" placeholder="Enter assessment title" oninput="state.builder.title=this.value" required></div>
          <div class="field"><label>Student instructions</label><textarea id="assessmentInstructions" rows="7" maxlength="1000" placeholder="Instructions shown before the student starts..." oninput="state.builder.instructions=this.value">${esc(state.builder.instructions||'')}</textarea></div>
          <div class="form-grid assessment-time-grid">
            <div class="field"><label>Announcement</label><input id="assessmentAnnouncement" type="datetime-local" value="${esc(toDateTimeInput(state.builder.announcementAt))}" onchange="state.builder.announcementAt=this.value?new Date(this.value).toISOString():null" required></div>
            <div class="field"><label>Question release</label><input id="assessmentRelease" type="datetime-local" value="${esc(toDateTimeInput(state.builder.releaseAt))}" onchange="state.builder.releaseAt=this.value?new Date(this.value).toISOString():null" required></div>
            <div class="field"><label>Overall deadline</label><input id="assessmentDeadline" type="datetime-local" value="${esc(toDateTimeInput(state.builder.deadlineAt))}" onchange="state.builder.deadlineAt=this.value?new Date(this.value).toISOString():null" required></div>
            <div class="field"><label>Solution release (optional)</label><input id="assessmentSolutions" type="datetime-local" value="${esc(toDateTimeInput(state.builder.solutionReleaseAt))}" onchange="state.builder.solutionReleaseAt=this.value?new Date(this.value).toISOString():null"></div>
            <div class="field"><label>Duration (minutes)</label><input id="assessmentDuration" type="number" min="1" max="480" value="${esc(state.builder.duration||60)}" oninput="state.builder.duration=Number(this.value)" required></div>
            <div class="field"><label>Publishing status</label><select id="assessmentStatus" onchange="state.builder.status=this.value"><option value="draft" ${state.builder.status==='draft'?'selected':''}>Draft</option><option value="published" ${state.builder.status==='published'?'selected':''}>Published</option><option value="archived" ${state.builder.status==='archived'?'selected':''}>Archived</option></select></div>
          </div>
          <div class="assessment-settings-box"><h3>Assessment settings</h3><div class="assessment-settings-grid">${settings.map(([key,title,desc])=>`<button type="button" class="assessment-setting ${state.builder[key]?'selected':''}" onclick="toggleAssessmentBuilderSetting('${key}')"><span class="builder-check">${state.builder[key]?'✓':''}</span><span><strong>${esc(title)}</strong><small>${esc(desc)}</small></span></button>`).join('')}</div></div>
        </div>
        <aside class="assessment-builder-side panel">
          <div class="field"><label>Subject *</label><select onchange="changeBuilderSubject(this.value)">${data.subjects.filter(s=>s.active!==false).map(s=>`<option value="${s.id}" ${s.id===subject.id?'selected':''}>${esc(s.code)} — ${esc(s.name)}</option>`).join('')}</select></div>
          <div class="builder-unit-head"><label>Assessment units</label><small>Select one or more</small></div>
          <input class="builder-unit-search" placeholder="Search units..." value="${esc(ui.unitSearch)}" oninput="state.assessmentBuilderUi.unitSearch=this.value;render()">
          <div class="builder-unit-list">${unitOptions||'<div class="empty">No active Units.</div>'}</div>
          <div class="builder-summary-grid"><div><span>Selected units</span><strong>${selectedUnits().length}</strong></div><div><span>Questions selected</span><strong>${selected.length}</strong></div><div><span>Students assigned automatically</span><strong>${students.length}</strong></div></div>
          <p class="builder-auto-note">ⓘ All active students enrolled in ${esc(subject.code)} are assigned automatically by the backend. Question content, Unit and Concept are snapshotted when saved.</p>
        </aside>
      </section>
      <section class="section panel assessment-question-bank">
        <div class="section-head"><div><h2>Eligible Question Bank</h2><p>${esc(subject.code)} — ${esc(subject.name)} · ${selectedUnits().length} unit${selectedUnits().length===1?'':'s'} selected</p></div><div class="builder-selected-meta"><span>${selected.length} selected</span><strong>${selectedMarks} marks</strong></div></div>
        <div class="assessment-question-tools">
          <select onchange="state.builder.type=this.value;render()"><option value="">All question types</option>${['MCQ','Short','Case Study'].map(t=>`<option value="${t}" ${state.builder.type===t?'selected':''}>${t}</option>`).join('')}</select>
          <select onchange="state.builder.difficulty=this.value;render()"><option value="">All difficulty levels</option>${['Basic','Moderate','Advanced'].map(t=>`<option value="${t}" ${state.builder.difficulty===t?'selected':''}>${t}</option>`).join('')}</select>
          <select disabled><option>${concepts.length?`Concepts available: ${concepts.length}`:'All concepts'}</option></select>
          <input placeholder="Search questions..." value="${esc(state.builder.search||'')}" oninput="state.builder.search=this.value;render()">
        </div>
        ${!state.builder.chapterIds.size?'<div class="empty builder-question-empty">Select Unit(s) above.</div>':!ui.showQuestions?'<div class="empty builder-question-empty"><strong>Select units and click “Browse questions”</strong><br><small>to view and add questions to this assessment.</small><br><button class="btn" style="margin-top:14px" onclick="showAssessmentBuilderQuestions()">Browse questions</button></div>':`<div class="builder-question-results">${questionCards||'<div class="empty">No questions match these filters.</div>'}</div>`}
      </section>
      <div class="assessment-builder-footer"><button class="btn" onclick="nav('assessments')">Cancel</button><div><button class="btn" type="button" onclick="previewBuilderAssessment()">Preview as student</button><button class="btn" onclick="state.builder.status='draft';saveAssessmentLive()">Save as draft</button><button class="btn primary" onclick="saveAssessmentLive()">Save assessment →</button></div></div>`;
  };
})();
