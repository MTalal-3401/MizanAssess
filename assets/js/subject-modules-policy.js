/* MizanAssess academic hierarchy policy: Subject -> Module -> Unit -> Concept. */
(function () {
  'use strict';

  const baseGetCatalog = window.MAM_SUPABASE?.getAcademicCatalog;
  const baseSaveChapter = window.MAM_SUPABASE?.saveChapter;
  const baseQuestionBank = typeof renderQuestionBank === 'function' ? renderQuestionBank : null;
  const baseTeacherNav = typeof teacherNav === 'function' ? teacherNav : null;
  const baseRenderRoute = typeof renderRoute === 'function' ? renderRoute : null;

  function clean(value) { return String(value ?? '').trim(); }
  function esc(value) { return typeof h === 'function' ? h(value) : clean(value); }
  function client() { return window.supabaseClient; }
  function modules() { return state.academicCatalog?.modules || []; }
  function concepts() { return state.academicCatalog?.concepts || []; }
  function unitsForModule(moduleId) { return data.chapters.filter(u => String(u.moduleId) === String(moduleId)); }
  function conceptsForUnit(unitId) { return concepts().filter(c => String(c.unitId) === String(unitId)); }
  function selectedSubject() { return data.subjects.find(s => s.id === state.catalogSubjectId) || data.subjects[0] || null; }

  async function refreshCatalog() {
    const catalog = await window.MAM_SUPABASE.getAcademicCatalog(true);
    applyAcademicCatalog(catalog);
    render();
  }

  if (window.MAM_SUPABASE && typeof baseGetCatalog === 'function') {
    window.MAM_SUPABASE.getAcademicCatalog = async function getAcademicCatalogWithModules(includeInactive = false) {
      const catalog = await baseGetCatalog(includeInactive);
      let modulesQuery = client().from('subject_modules').select('id, subject_id, code, name, position, active').order('subject_id').order('position').order('code');
      let conceptsQuery = client().from('concepts').select('id, chapter_id, name, description, learning_objective, active').order('chapter_id').order('name');
      if (!includeInactive) {
        modulesQuery = modulesQuery.eq('active', true);
        conceptsQuery = conceptsQuery.eq('active', true);
      }
      const [moduleResult, conceptResult, unitResult] = await Promise.all([
        modulesQuery,
        conceptsQuery,
        client().from('chapters').select('id, module_id')
      ]);
      if (moduleResult.error) throw moduleResult.error;
      if (conceptResult.error) throw conceptResult.error;
      if (unitResult.error) throw unitResult.error;
      const unitRows = new Map((unitResult.data || []).map(row => [String(row.id), row]));
      catalog.modules = (moduleResult.data || []).map(row => ({
        id: String(row.id), dbId: Number(row.id), subjectId: String(row.subject_id),
        code: row.code, name: row.name, position: Number(row.position), active: Boolean(row.active)
      }));
      catalog.chapters = (catalog.chapters || []).map(unit => { const release=unitRows.get(String(unit.id))||{}; return { ...unit, moduleId: release.module_id == null ? '' : String(release.module_id) }; });
      catalog.concepts = (conceptResult.data || []).map(row => ({
        id: String(row.id), dbId: Number(row.id), unitId: String(row.chapter_id),
        name: row.name, description: row.description || '', learningObjective: row.learning_objective || '', active: Boolean(row.active)
      }));
      return catalog;
    };

    window.MAM_SUPABASE.saveModule = async function saveModule(values) {
      const payload = {
        subject_id: Number(values.subjectId), code: clean(values.code).toUpperCase(),
        name: clean(values.name), position: Number(values.position), active: values.active !== false
      };
      const query = values.id
        ? client().from('subject_modules').update(payload).eq('id', Number(values.id))
        : client().from('subject_modules').insert(payload);
      const result = await query.select('id, subject_id, code, name, position, active').single();
      if (result.error) throw result.error;
      return result.data;
    };

    window.MAM_SUPABASE.saveChapter = async function saveUnitWithModule(values) {
      if (!values.moduleId) return baseSaveChapter(values);
      const payload = {
        subject_id: Number(values.subjectId), module_id: Number(values.moduleId),
        code: clean(values.code).toUpperCase(), name: clean(values.name),
        position: Number(values.position), active: values.active !== false
      };
      const query = values.id
        ? client().from('chapters').update(payload).eq('id', Number(values.id))
        : client().from('chapters').insert(payload);
      const result = await query.select('id, subject_id, module_id, code, name, position, active').single();
      if (result.error) throw result.error;
      return result.data;
    };

    window.MAM_SUPABASE.saveConcept = async function saveConcept(values) {
      const payload = {
        chapter_id: Number(values.unitId), name: clean(values.name),
        description: clean(values.description) || null,
        learning_objective: clean(values.learningObjective) || null,
        active: values.active !== false
      };
      const query = values.id
        ? client().from('concepts').update(payload).eq('id', Number(values.id))
        : client().from('concepts').insert(payload);
      const result = await query.select('id, chapter_id, name, description, learning_objective, active').single();
      if (result.error) throw result.error;
      return result.data;
    };


    window.MAM_SUPABASE.setCatalogActive = async function setCatalogActive(table, id, active) {
      if (!['subjects', 'subject_modules', 'chapters', 'concepts'].includes(table)) throw new Error('Invalid catalogue item.');
      const result = await client().from(table).update({ active: Boolean(active) }).eq('id', Number(id));
      if (result.error) throw result.error;
    };
  }

  teacherNav = function teacherNavWithSubjects() {
    return [['home','Overview'],['students','Students'],['requests','Requests'],['subjects','Subjects'],['question-bank','Question Bank'],['assessments','Assessments'],['teacher-profile','Profile']];
  };

  renderRoute = function renderRouteWithSubjects() {
    if (state.user?.role !== 'student' && state.route === 'subjects') return renderSubjectManagement();
    return baseRenderRoute();
  };

  renderQuestionBank = function renderQuestionBankOnly() {
    const subjectOptions=data.subjects.map(s=>`<option value="${s.id}" ${state.qb.subjectId===s.id?'selected':''}>${esc(s.code)} — ${esc(s.name)}${s.active===false?' (Archived)':''}</option>`).join('');
    const units=data.chapters.filter(u=>!state.qb.subjectId||u.subjectId===state.qb.subjectId);
    const qs=filteredQuestions();
    return `${pageHead('Content','Question Bank','Upload, search and manage assessment questions. Subject, Module, Unit and Concept structure is maintained separately under Subjects.',`<button class="btn primary" onclick="openQuestionImport()">Upload question bank</button><button id="downloadQuestionTemplate" class="btn" onclick="downloadQuestionBankTemplate()">Download Excel template</button>`)}<section class="panel"><div class="section-head"><div><h2>Database questions</h2><p>Questions are classified by Subject → Module → Unit → Concept.</p></div><span class="status accepted">${data.questions.length} total</span></div><div class="filters"><input placeholder="Search question, code, concept or source" value="${esc(state.qb.search)}" oninput="state.qb.search=this.value;render()"><select onchange="state.qb.subjectId=this.value;state.qb.chapterId='';render()"><option value="">All subjects</option>${subjectOptions}</select><select onchange="state.qb.chapterId=this.value;render()"><option value="">All Units</option>${units.map(u=>`<option value="${u.id}" ${state.qb.chapterId===u.id?'selected':''}>Unit ${u.number} — ${esc(u.name)}</option>`).join('')}</select><select onchange="state.qb.type=this.value;render()"><option value="">All types</option>${['MCQ','Short','Case Study'].map(t=>`<option ${state.qb.type===t?'selected':''}>${t}</option>`).join('')}</select></div><div class="muted" style="margin-bottom:14px">${qs.length} questions visible</div>${qs.map(q=>renderQBCard(q)).join('')||'<div class="empty">No questions match these filters.</div>'}</section>`;
  };

  window.selectManagedSubject = function selectManagedSubject(id) { state.catalogSubjectId = String(id); render(); };

  window.addManagedSubject = async function addManagedSubject(event) {
    event.preventDefault();
    try {
      await window.MAM_SUPABASE.saveSubject({
        academicLevelId: event.target.level.value, code: event.target.code.value,
        name: event.target.name.value, active: true
      });
      event.target.reset(); await refreshCatalog(); toast('Subject created.');
    } catch (error) { toast(error?.message || 'Subject could not be created.'); }
  };

  window.addManagedModule = async function addManagedModule(event) {
    event.preventDefault(); const subject=selectedSubject(); if(!subject)return;
    try {
      await window.MAM_SUPABASE.saveModule({ subjectId: subject.dbId, code:event.target.code.value, name:event.target.name.value, position:event.target.position.value, active:true });
      event.target.reset(); await refreshCatalog(); toast('Module created.');
    } catch(error){ toast(error?.message||'Module could not be created.'); }
  };

  window.addManagedUnit = async function addManagedUnit(event,moduleId) {
    event.preventDefault(); const subject=selectedSubject(); if(!subject)return;
    try {
      await window.MAM_SUPABASE.saveChapter({ subjectId:subject.dbId, moduleId:Number(moduleId), code:event.target.code.value, name:event.target.name.value, position:event.target.position.value, active:true });
      event.target.reset(); await refreshCatalog(); toast('Unit created.');
    } catch(error){ toast(error?.message||'Unit could not be created.'); }
  };

  window.addManagedConcept = async function addManagedConcept(event,unitId) {
    event.preventDefault();
    try {
      await window.MAM_SUPABASE.saveConcept({ unitId:Number(unitId), name:event.target.name.value, description:event.target.description.value, learningObjective:event.target.objective.value, active:true });
      event.target.reset(); await refreshCatalog(); toast('Concept created.');
    } catch(error){ toast(error?.message||'Concept could not be created.'); }
  };

  window.toggleCatalogActive = async function toggleCatalogActive(table,id,current) {
    try { await window.MAM_SUPABASE.setCatalogActive(table,id,!current); await refreshCatalog(); toast(!current?'Item activated.':'Item archived.'); }
    catch(error){ toast(error?.message||'Catalogue item could not be updated.'); }
  };

  function renderSubjectManagement() {
    const subject=selectedSubject();
    const subjectModules=subject?modules().filter(m=>m.subjectId===subject.id).sort((a,b)=>a.position-b.position):[];
    const levelOptions=(data.academicLevels||[]).filter(l=>l.active!==false).map(l=>`<option value="${l.dbId||l.id}">${esc(l.code)} — ${esc(l.name)}</option>`).join('');
    const subjectList=data.subjects.map(s=>`<button class="chapter-check ${subject?.id===s.id?'selected':''}" onclick="selectManagedSubject('${s.id}')">${esc(s.code)} · ${esc(s.name)}${s.active===false?' (Archived)':''}</button>`).join('');
    const hierarchy=subjectModules.map(module=>{
      const units=unitsForModule(module.id).sort((a,b)=>a.position-b.position);
      return `<div class="panel" style="margin-top:16px"><div class="section-head"><div><span class="eyebrow">Module ${module.position}</span><h2>${esc(module.code)} — ${esc(module.name)}</h2></div><div><button class="btn small" onclick="toggleCatalogActive('subject_modules',${module.dbId},${module.active})">${module.active?'Archive':'Activate'}</button></div></div><form onsubmit="addManagedUnit(event,${module.dbId})" class="form-grid"><div class="field"><label>Unit code</label><input name="code" required></div><div class="field"><label>Unit name</label><input name="name" required></div><div class="field"><label>Unit no.</label><input name="position" type="number" min="1" required></div><div class="field" style="align-self:end"><button class="btn" type="submit">Add Unit</button></div></form>${units.length?units.map(unit=>`<div class="panel" style="margin-top:12px;background:var(--surface-soft,#f8faf9)"><div class="section-head"><div><strong>Unit ${unit.position}: ${esc(unit.name)}</strong><p>${esc(unit.code)} · ${conceptsForUnit(unit.id).length} concepts</p></div><div><button class="btn small" onclick="toggleCatalogActive('chapters',${unit.dbId},${unit.active})">${unit.active?'Archive':'Activate'}</button></div></div><div class="chapter-checks">${conceptsForUnit(unit.id).map(c=>`<span class="chapter-check ${c.active?'selected':''}">${esc(c.name)} <button type="button" style="border:0;background:none;cursor:pointer" onclick="toggleCatalogActive('concepts',${c.dbId},${c.active})">${c.active?'×':'↺'}</button></span>`).join('')||'<span class="muted">No concepts yet.</span>'}</div><form onsubmit="addManagedConcept(event,${unit.dbId})" class="form-grid" style="margin-top:12px"><div class="field"><label>Concept name</label><input name="name" required></div><div class="field"><label>Description</label><input name="description"></div><div class="field"><label>Learning objective</label><input name="objective"></div><div class="field" style="align-self:end"><button class="btn small" type="submit">Add Concept</button></div></form></div>`).join(''):'<div class="empty" style="margin-top:12px">No Units in this Module yet.</div>'}</div>`;
    }).join('');
    return `${pageHead('Academic catalogue','Subjects','Manage the academic hierarchy independently from the Question Bank: Subject → Module → Unit → Concept.')}<section class="grid two"><div class="panel"><div class="section-head"><div><h2>Subjects</h2><p>Select a subject to manage its hierarchy.</p></div></div><div class="chapter-checks">${subjectList||'<span class="muted">No subjects configured.</span>'}</div><form onsubmit="addManagedSubject(event)" class="form-grid" style="margin-top:18px"><div class="field"><label>Academic level</label><select name="level" required>${levelOptions}</select></div><div class="field"><label>Subject code</label><input name="code" required></div><div class="field"><label>Subject name</label><input name="name" required></div><div class="field" style="align-self:end"><button class="btn primary" type="submit">Add Subject</button></div></form></div><div class="panel">${subject?`<span class="eyebrow">Selected subject</span><h2>${esc(subject.code)} — ${esc(subject.name)}</h2><p class="muted">${subjectModules.length} Modules · ${data.chapters.filter(u=>u.subjectId===subject.id).length} Units · ${concepts().filter(c=>data.chapters.some(u=>u.id===c.unitId&&u.subjectId===subject.id)).length} Concepts</p><button class="btn small" onclick="toggleCatalogActive('subjects',${subject.dbId},${subject.active})">${subject.active?'Archive subject':'Activate subject'}</button><form onsubmit="addManagedModule(event)" class="form-grid" style="margin-top:18px"><div class="field"><label>Module code</label><input name="code" placeholder="DATA" required></div><div class="field"><label>Module name</label><input name="name" placeholder="Data" required></div><div class="field"><label>Module no.</label><input name="position" type="number" min="1" required></div><div class="field" style="align-self:end"><button class="btn primary" type="submit">Add Module</button></div></form>`:'<div class="empty">Create or select a subject.</div>'}</div></section>${subject?`<section class="section">${hierarchy||'<div class="panel empty">No Modules yet. Add the first Module above.</div>'}</section>`:''}`;
  }

  // Add Module to the Pilot Excel template and validate Module/Unit consistency client-side.
  if (window.MAM_IMPORT) {
    const previousBuild = window.MAM_IMPORT.buildQuestionBankTemplate;
    const previousParse = window.MAM_IMPORT.parseQuestionBankFile;
    window.MAM_IMPORT.buildQuestionBankTemplate = async function buildTemplateWithModules(catalog) {
      const buffer=await previousBuild(catalog); const workbook=new window.ExcelJS.Workbook(); await workbook.xlsx.load(buffer);
      const questions=workbook.getWorksheet('Questions');
      if(questions){questions.getCell('T1').value='Module Code';questions.getCell('U1').value='Module Name';questions.getColumn(20).width=18;questions.getColumn(21).width=28;
        const firstUnit=(catalog.chapters||[])[0], firstModule=(catalog.modules||[]).find(m=>m.id===firstUnit?.moduleId); if(firstModule){questions.getCell('T2').value=firstModule.code;questions.getCell('U2').value=firstModule.name;}}
      const instructions=workbook.getWorksheet('Instructions'); if(instructions){const r=instructions.rowCount+2;instructions.getCell(r,1).value='Academic hierarchy';instructions.getCell(r,2).value='Every question belongs to Subject → Module → Unit → Concept. Module and Unit must match the structure maintained by the teacher under Subjects.';instructions.getRow(r).height=30;instructions.getCell(r,2).alignment={wrapText:true,vertical:'middle'};}
      const reference=workbook.getWorksheet('Subject Units'); if(reference){reference.getCell('G1').value='Module Code';reference.getCell('H1').value='Module Name';for(let row=2;row<=reference.rowCount;row++){const unitCode=clean(reference.getCell(row,4).value);const unit=(catalog.chapters||[]).find(u=>clean(u.code).toUpperCase()===unitCode.toUpperCase());const module=(catalog.modules||[]).find(m=>m.id===unit?.moduleId);reference.getCell(row,7).value=module?.code||'';reference.getCell(row,8).value=module?.name||'';}reference.getColumn(7).width=18;reference.getColumn(8).width=28;}
      return workbook.xlsx.writeBuffer();
    };
    window.MAM_IMPORT.parseQuestionBankFile = async function parseTemplateWithModules(file,catalog) {
      const buffer=await file.arrayBuffer(); const wb=window.XLSX.read(buffer,{type:'array'}); const rows=window.XLSX.utils.sheet_to_json(wb.Sheets.Questions||{}, {defval:'',raw:true});
      for(const row of rows){const unitCode=clean(row['Unit Code']||row['Chapter Code']).toUpperCase(), moduleCode=clean(row['Module Code']).toUpperCase(); if(!clean(row['External Question ID']))continue; if(!moduleCode)throw new Error(`Question ${row['External Question ID']} requires a Module Code.`); const unit=(catalog.chapters||[]).find(u=>clean(u.code).toUpperCase()===unitCode); const module=(catalog.modules||[]).find(m=>m.id===unit?.moduleId); if(!unit||!module||clean(module.code).toUpperCase()!==moduleCode)throw new Error(`Question ${row['External Question ID']}: Module ${moduleCode} does not match Unit ${unitCode}.`);}
      return previousParse(file,catalog);
    };
  }
})();