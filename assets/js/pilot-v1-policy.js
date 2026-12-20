/* MizanAssess Pilot v1 policy: Units, Concepts, automatic assessment assignment, and import template rules. */
(function () {
  'use strict';

  const originalImport = window.MAM_IMPORT;
  const originalGetQuestions = window.MAM_SUPABASE?.getQuestions;

  function clean(value) { return String(value ?? '').trim(); }
  function truthy(value) { return ['true', 'yes', 'y', '1', 'active'].includes(clean(value).toLowerCase()); }
  function key(value) { return clean(value).toUpperCase(); }

  // Enrich question records with immutable diagnostic metadata used later by AI summaries.
  if (window.MAM_SUPABASE && typeof originalGetQuestions === 'function') {
    window.MAM_SUPABASE.getQuestions = async function getQuestionsPilotV1() {
      const questions = await originalGetQuestions();
      if (!window.supabaseClient || !questions.length) return questions;
      const { data: metadata, error } = await window.supabaseClient
        .from('questions')
        .select('id, concept_id, active, concepts(id, name, description, learning_objective)');
      if (error) throw error;
      const byId = new Map((metadata || []).map(row => [String(row.id), row]));
      return questions.map(question => {
        const row = byId.get(String(question.dbId || question.id));
        const concept = Array.isArray(row?.concepts) ? row.concepts[0] : row?.concepts;
        return {
          ...question,
          conceptId: row?.concept_id == null ? '' : String(row.concept_id),
          conceptName: concept?.name || 'Unclassified',
          conceptDescription: concept?.description || '',
          learningObjective: concept?.learning_objective || '',
          active: row?.active !== false
        };
      });
    };
  }

  // Preserve the existing mature workbook parser, but translate the Pilot v1 visible
  // terminology/fields into the legacy internal columns before validation.
  if (originalImport) {
    const originalParse = originalImport.parseQuestionBankFile;
    const originalBuild = originalImport.buildQuestionBankTemplate;

    window.MAM_IMPORT.parseQuestionBankFile = async function parseQuestionBankFilePilotV1(file, catalog) {
      if (!file) throw new Error('Choose an Excel question-bank file.');
      const sourceBuffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(sourceBuffer, { type: 'array', dense: false });
      const questionSheet = workbook.Sheets.Questions;
      if (!questionSheet) throw new Error('Missing worksheet: Questions.');
      const sourceRows = window.XLSX.utils.sheet_to_json(questionSheet, { defval: '', raw: true });
      const pilotFields = new Map();

      sourceRows.forEach(row => {
        const externalId = key(row['External Question ID']);
        if (!externalId) return;
        const unitCode = clean(row['Unit Code'] || row['Chapter Code']);
        const concept = clean(row.Concept);
        const active = clean(row.Active) === '' ? true : truthy(row.Active);
        pilotFields.set(externalId, { unitCode, concept, active });
        row['Chapter Code'] = unitCode;
        row.Status = active ? 'Active' : 'Archived';
      });

      workbook.Sheets.Questions = window.XLSX.utils.json_to_sheet(sourceRows, { skipHeader: false });
      const transformed = window.XLSX.write(workbook, { type: 'array', bookType: 'xlsx' });
      const transformedFile = new File([transformed], file.name, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      const parsed = await originalParse(transformedFile, catalog);
      parsed.fileName = file.name;
      parsed.rows = parsed.rows.map(row => {
        const pilot = pilotFields.get(key(row.externalId));
        if (!pilot?.concept) throw new Error(`Question ${row.externalId} requires a Concept.`);
        return {
          ...row,
          unitCode: pilot.unitCode,
          chapterCode: pilot.unitCode,
          concept: pilot.concept,
          active: pilot.active,
          status: pilot.active ? 'active' : 'archived'
        };
      });
      return parsed;
    };

    window.MAM_IMPORT.buildQuestionBankTemplate = async function buildQuestionBankTemplatePilotV1(catalog) {
      const originalBuffer = await originalBuild(catalog);
      const workbook = new window.ExcelJS.Workbook();
      await workbook.xlsx.load(originalBuffer);

      const questions = workbook.getWorksheet('Questions');
      if (questions) {
        questions.getCell('E1').value = 'Unit Code';
        questions.getCell('F1').value = 'Unit Name';
        questions.getCell('P1').value = 'Active';
        questions.getCell('Q1').value = 'Concept';
        questions.getCell('P2').value = 'TRUE';
        questions.getCell('Q2').value = 'Example Concept - replace before upload';
        questions.getColumn(16).width = 12;
        questions.getColumn(17).width = 30;
        for (let row = 2; row <= 500; row += 1) {
          questions.getCell(row, 16).dataValidation = {
            type: 'list', allowBlank: true, formulae: ['"TRUE,FALSE"'],
            showErrorMessage: true, errorStyle: 'error',
            errorTitle: 'Invalid active value', error: 'Choose TRUE or FALSE.'
          };
        }
      }

      const reference = workbook.getWorksheet('Subject Chapters');
      if (reference) {
        reference.name = 'Subject Units';
        reference.getCell('D1').value = 'Unit Code';
        reference.getCell('E1').value = 'Unit No.';
        reference.getCell('F1').value = 'Unit Name';
        if (questions) {
          const endRow = Math.max(reference.rowCount, 2);
          for (let row = 2; row <= 500; row += 1) {
            questions.getCell(row, 2).dataValidation.formulae = [`'Subject Units'!$A$2:$A$${endRow}`];
            questions.getCell(row, 3).dataValidation.formulae = [`'Subject Units'!$B$2:$B$${endRow}`];
            questions.getCell(row, 5).dataValidation.formulae = [`'Subject Units'!$D$2:$D$${endRow}`];
          }
        }
      }

      const instructions = workbook.getWorksheet('Instructions');
      if (instructions) {
        instructions.eachRow(row => row.eachCell(cell => {
          if (typeof cell.value === 'string') {
            cell.value = cell.value
              .replace(/chapters/gi, match => match[0] === 'C' ? 'Units' : 'units')
              .replace(/chapter/gi, match => match[0] === 'C' ? 'Unit' : 'unit');
          }
        }));
        const start = instructions.rowCount + 2;
        instructions.getCell(start, 1).value = 'Concept';
        instructions.getCell(start, 2).value = 'Every question must be assigned to the specific Concept it assesses within the selected Unit. Concepts are diagnostic metadata and are not used to select questions when creating an assessment.';
        instructions.getCell(start + 1, 1).value = 'AI / ChatGPT instruction';
        instructions.getCell(start + 1, 2).value = 'If ChatGPT or another AI fills this template, mark Active as TRUE for every generated question unless explicitly instructed otherwise.';
        instructions.getCell(start + 2, 1).value = 'Active';
        instructions.getCell(start + 2, 2).value = 'TRUE makes the question available for assessment creation. FALSE archives it while preserving historical records.';
        [start, start + 1, start + 2].forEach(rowNumber => {
          instructions.getCell(rowNumber, 1).font = { name: 'Aptos', size: 10, bold: true };
          instructions.getCell(rowNumber, 2).alignment = { vertical: 'middle', wrapText: true };
          instructions.getRow(rowNumber).height = 30;
        });
      }

      const rules = workbook.getWorksheet('Validation Rules');
      if (rules) {
        rules.addRow(['Unit & Concept', 'Every question must contain a valid active Unit and a non-blank Concept.']);
        rules.addRow(['Active', 'Use TRUE for assessment-ready questions and FALSE only for archived questions.']);
        rules.addRow(['AI / ChatGPT', 'When AI populates the workbook, all generated questions must be marked TRUE unless the user explicitly says otherwise.']);
        rules.eachRow(row => row.eachCell(cell => {
          if (typeof cell.value === 'string') cell.value = cell.value.replace(/chapters/gi, 'units').replace(/chapter/gi, 'unit');
        }));
      }

      return workbook.xlsx.writeBuffer();
    };

    window.MAM_IMPORT.downloadQuestionBankTemplate = async function downloadQuestionBankTemplatePilotV1(catalog) {
      const buffer = await window.MAM_IMPORT.buildQuestionBankTemplate(catalog);
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'MizanAssess-Question-Bank-Import.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }

  // Replace the assessment builder with server-authoritative automatic subject assignment.
  if (typeof renderAssessmentBuilder === 'function') {
    renderAssessmentBuilder = function renderAssessmentBuilderPilotV1() {
      const subject = getSubject(state.builder.subjectId);
      if (!subject) return `${pageHead('Assessment builder','No active subjects','Create an active subject and import questions before building an assessment.')}<section class="panel empty">No assessment-ready subject is available.</section>`;
      const units = data.chapters.filter(unit => unit.subjectId === subject.id && unit.active !== false);
      const base = data.questions.filter(q => q.subjectId === subject.id && state.builder.chapterIds.has(q.chapterId) && q.status === 'Active' && q.active !== false);
      const term = (state.builder.search || '').trim().toLowerCase();
      const eligible = base.filter(q => (!state.builder.type || q.type === state.builder.type) && (!state.builder.difficulty || q.difficulty === state.builder.difficulty) && (!term || `${q.id} ${q.title} ${q.text} ${q.scenario || ''} ${q.source} ${q.conceptName || ''}`.toLowerCase().includes(term)));
      const selected = [...state.builder.selected].map(getQuestion).filter(Boolean);
      const eligibleStudents = data.students.filter(student => student.status === 'Active' && student.enrolledSubjectIds.includes(subject.id));
      return `${pageHead('Assessment builder',state.selectedAssessmentId?'Edit assessment':'New assessment','Schedule and publish one secure assessment. Students are assigned automatically from the selected subject.',`<button id="saveAssessmentButton" class="btn primary" onclick="saveAssessmentLive()">Save assessment</button>`)}<section class="grid two"><div class="panel"><div class="form-grid"><div class="field wide"><label>Assessment title</label><input id="assessmentTitle" value="${h(state.builder.title||'')}" maxlength="200" oninput="state.builder.title=this.value" required></div><div class="field wide"><label>Student instructions</label><textarea id="assessmentInstructions" rows="3" placeholder="Instructions shown before the student starts" oninput="state.builder.instructions=this.value">${h(state.builder.instructions||'')}</textarea></div><div class="field"><label>Announcement</label><input id="assessmentAnnouncement" type="datetime-local" value="${h(toDateTimeInput(state.builder.announcementAt))}" onchange="state.builder.announcementAt=this.value?new Date(this.value).toISOString():null" required></div><div class="field"><label>Question release</label><input id="assessmentRelease" type="datetime-local" value="${h(toDateTimeInput(state.builder.releaseAt))}" onchange="state.builder.releaseAt=this.value?new Date(this.value).toISOString():null" required></div><div class="field"><label>Overall deadline</label><input id="assessmentDeadline" type="datetime-local" value="${h(toDateTimeInput(state.builder.deadlineAt))}" onchange="state.builder.deadlineAt=this.value?new Date(this.value).toISOString():null" required></div><div class="field"><label>Solution release (optional)</label><input id="assessmentSolutions" type="datetime-local" value="${h(toDateTimeInput(state.builder.solutionReleaseAt))}" onchange="state.builder.solutionReleaseAt=this.value?new Date(this.value).toISOString():null"></div><div class="field"><label>Duration (minutes)</label><input id="assessmentDuration" type="number" min="1" max="480" value="${h(state.builder.duration||60)}" oninput="state.builder.duration=Number(this.value)" required></div><div class="field"><label>Publishing status</label><select id="assessmentStatus" onchange="state.builder.status=this.value"><option value="draft" ${state.builder.status==='draft'?'selected':''}>Draft</option><option value="published" ${state.builder.status==='published'?'selected':''}>Published</option><option value="archived" ${state.builder.status==='archived'?'selected':''}>Archived</option></select></div></div></div><div class="panel"><div class="field"><label>Subject</label><select onchange="changeBuilderSubject(this.value)">${data.subjects.filter(s=>s.active!==false).map(s=>`<option value="${s.id}" ${s.id===subject.id?'selected':''}>${h(s.code)} — ${h(s.name)}</option>`).join('')}</select></div><div class="field" style="margin-top:15px"><label>Assessment Units</label><div class="chapter-checks">${units.map(unit=>`<button type="button" class="chapter-check ${state.builder.chapterIds.has(unit.id)?'selected':''}" onclick="toggleChapter('${unit.id}')">Unit ${unit.number} · ${h(unit.name)}</button>`).join('')||'<span class="muted">No active Units configured.</span>'}</div></div><div class="kpi-strip" style="grid-template-columns:1fr 1fr 1fr;margin-top:20px"><div class="metric"><span>Selected questions</span><strong>${selected.length}</strong></div><div class="metric"><span>Marks</span><strong>${selected.reduce((n,q)=>n+q.marks,0)}</strong></div><div class="metric"><span>Students assigned automatically</span><strong>${eligibleStudents.length}</strong></div></div><p class="muted">All active students enrolled in ${h(subject.code)} are assigned automatically by the backend. Question content, Unit and Concept are snapshotted when saved.</p></div></section><section class="section panel"><div class="section-head"><div><h2>Eligible Question Bank</h2><p>${h(subject.name)} · ${eligible.length} visible</p></div></div>${state.builder.chapterIds.size?`<div class="filters assessment-filters"><input placeholder="Search eligible questions or concepts" value="${h(state.builder.search||'')}" oninput="state.builder.search=this.value;render()"><select onchange="state.builder.type=this.value;render()"><option value="">All types</option>${['MCQ','Short','Case Study'].map(x=>`<option ${state.builder.type===x?'selected':''}>${x}</option>`).join('')}</select><select onchange="state.builder.difficulty=this.value;render()"><option value="">All difficulties</option>${['Basic','Moderate','Advanced'].map(x=>`<option ${state.builder.difficulty===x?'selected':''}>${x}</option>`).join('')}</select></div>${eligible.map(q=>renderQBCard(q,true)).join('')||'<div class="empty">No questions match the current search/filter within the selected Units.</div>'}`:'<div class="empty">Select Unit(s) above.</div>'}</section>`;
    };

    saveAssessmentLive = async function saveAssessmentLivePilotV1() {
      if (!state.builder.chapterIds.size) return toast('Select at least one Unit.');
      if (!state.builder.selected.size) return toast('Select at least one question.');
      const title = $('#assessmentTitle')?.value.trim(), status = $('#assessmentStatus')?.value;
      if (!title) return toast('Enter an assessment title.');
      const announcementAt=inputIso('assessmentAnnouncement'),releaseAt=inputIso('assessmentRelease'),deadlineAt=inputIso('assessmentDeadline'),solutionReleaseAt=inputIso('assessmentSolutions');
      if(!announcementAt||!releaseAt||!deadlineAt)return toast('Enter valid announcement, release and deadline times.');
      const button=$('#saveAssessmentButton');button.disabled=true;button.textContent='Saving…';
      try {
        const selected=[...state.builder.selected].map(getQuestion).filter(Boolean);
        const result=await window.MAM_SUPABASE.saveAssessment({publicId:state.selectedAssessmentId,subjectId:getSubject(state.builder.subjectId).dbId,title,instructions:$('#assessmentInstructions')?.value.trim()||'',announcementAt,releaseAt,deadlineAt,solutionReleaseAt,durationMinutes:Number($('#assessmentDuration')?.value),status,questionIds:selected.map(question=>question.dbId||question.id),studentUserIds:[]});
        await refreshAssessmentData();
        const assigned=Number(result?.assignedStudentCount)||0;
        toast(status==='published'?`Assessment published to ${assigned} enrolled student${assigned===1?'':'s'}.`:'Assessment saved.');
        nav('assessments');
      } catch(error) { button.disabled=false;button.textContent='Save assessment';toast(error?.message||'The assessment could not be saved.'); }
    };
  }

  // Question Bank is displayed by Unit and then Concept. Concept remains diagnostic metadata;
  // it is deliberately not an assessment-selection filter.
  if (typeof renderQuestionBank === 'function') {
    renderQuestionBank = function renderQuestionBankPilotV1() {
      const subjectOptions=data.subjects.map(s=>`<option value="${s.id}" ${state.qb.subjectId===s.id?'selected':''}>${h(s.code)} — ${h(s.name)}${s.active===false?' (Archived)':''}</option>`).join('');
      const units=data.chapters.filter(c=>!state.qb.subjectId||c.subjectId===state.qb.subjectId);
      const qs=filteredQuestions();
      const groups=[];
      const unitOrder=new Map(data.chapters.map((unit,index)=>[unit.id,index]));
      const grouped=new Map();
      qs.forEach(q=>{const u=q.chapterId||'none',c=q.conceptName||'Unclassified';if(!grouped.has(u))grouped.set(u,new Map());const concepts=grouped.get(u);if(!concepts.has(c))concepts.set(c,[]);concepts.get(c).push(q);});
      [...grouped.entries()].sort((a,b)=>(unitOrder.get(a[0])??9999)-(unitOrder.get(b[0])??9999)).forEach(([unitId,concepts])=>{const unit=getChapter(unitId);groups.push(`<div class="section-head" style="margin-top:22px"><div><h2>${unit?`Unit ${unit.number} — ${h(unit.name)}`:'Unit not classified'}</h2><p>${[...concepts.values()].reduce((n,rows)=>n+rows.length,0)} question(s)</p></div></div>`);[...concepts.entries()].sort((a,b)=>a[0].localeCompare(b[0])).forEach(([concept,rows])=>{groups.push(`<div class="concept-group"><div class="eyebrow" style="margin:14px 0 8px">Concept: ${h(concept)}</div>${rows.map(q=>renderQBCard(q)).join('')}</div>`);});});
      return `${pageHead('Content','Question Bank','Upload Excel question banks organised as Subject → Unit → Concept.',`<button class="btn primary" onclick="openQuestionImport()">Upload question bank</button><button id="downloadQuestionTemplate" class="btn" onclick="downloadQuestionBankTemplate()" title="Includes the latest active subjects and Units">Download Excel template</button>`)}${renderCatalogManager()}<section class="section panel"><div class="section-head"><div><h2>Database questions</h2><p>Concepts support diagnostics and AI learning analysis; assessments are selected by Subject and Unit.</p></div><span class="status accepted">${data.questions.length} total</span></div><div class="filters"><input placeholder="Search question, code, source or concept" value="${h(state.qb.search)}" oninput="state.qb.search=this.value;render()"><select onchange="state.qb.subjectId=this.value;state.qb.chapterId='';render()"><option value="">All subjects</option>${subjectOptions}</select><select onchange="state.qb.chapterId=this.value;render()"><option value="">All Units</option>${units.map(c=>`<option value="${c.id}" ${state.qb.chapterId===c.id?'selected':''}>Unit ${c.number} — ${h(c.name)}</option>`).join('')}</select><select onchange="state.qb.type=this.value;render()"><option value="">All types</option>${['MCQ','Short','Case Study'].map(t=>`<option ${state.qb.type===t?'selected':''}>${t}</option>`).join('')}</select></div><div class="muted" style="margin-bottom:14px">${qs.length} questions visible</div>${groups.join('')||'<div class="empty">No questions match these filters.</div>'}</section>`;
    };
  }

  // Final terminology guard for remaining legacy UI copy. Internal table/variable names remain unchanged.
  function replaceTerminology(root=document.body) {
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    nodes.forEach(node=>{if(!node.nodeValue)return;node.nodeValue=node.nodeValue.replace(/\bChapters\b/g,'Units').replace(/\bchapters\b/g,'units').replace(/\bChapter\b/g,'Unit').replace(/\bchapter\b/g,'unit').replace(/\bCh\s+(\d+)/g,'Unit $1');});
    root.querySelectorAll?.('[placeholder],[title]').forEach(el=>['placeholder','title'].forEach(attr=>{if(el.hasAttribute(attr)){const value=el.getAttribute(attr);el.setAttribute(attr,value.replace(/\bchapters\b/gi,'Units').replace(/\bchapter\b/gi,'Unit'));}}));
  }
  const observer=new MutationObserver(mutations=>mutations.forEach(m=>m.addedNodes.forEach(node=>{if(node.nodeType===Node.ELEMENT_NODE)replaceTerminology(node);else if(node.nodeType===Node.TEXT_NODE&&node.nodeValue)node.nodeValue=node.nodeValue.replace(/\bChapters\b/g,'Units').replace(/\bchapters\b/g,'units').replace(/\bChapter\b/g,'Unit').replace(/\bchapter\b/g,'unit');})));
  replaceTerminology();
  observer.observe(document.body,{childList:true,subtree:true});
})();
