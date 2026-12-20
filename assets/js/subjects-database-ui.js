/* Database-style Subjects management UI for MizanAssess. */
(function(){
  'use strict';

  function clean(v){return String(v??'').trim();}
  function esc(v){return typeof h==='function'?h(v):clean(v);}
  function modules(){return state.academicCatalog?.modules||[];}
  function concepts(){return state.academicCatalog?.concepts||[];}
  function selectedSubject(){return data.subjects.find(s=>s.id===state.catalogSubjectId)||data.subjects[0]||null;}
  function subjectModules(subject){return subject?modules().filter(m=>m.subjectId===subject.id).sort((a,b)=>a.position-b.position):[];}
  function subjectUnits(subject){return subject?data.chapters.filter(u=>u.subjectId===subject.id).sort((a,b)=>a.position-b.position):[];}
  function unitConcepts(unitId){return concepts().filter(c=>String(c.unitId)===String(unitId));}
  function activeCount(items){return items.filter(x=>x.active!==false).length;}
  function questionCountForSubject(subject){return subject?data.questions.filter(q=>q.subjectId===subject.id).length:0;}

  if(typeof renderRoute!=='function') return;
  const baseRenderRoute=renderRoute;
  renderRoute=function renderRouteDatabaseSubjects(){
    if(state.user?.role!=='student'&&state.route==='subjects') return renderSubjectsDatabase();
    return baseRenderRoute();
  };

  window.subjectDbSelectSubject=function(id){state.catalogSubjectId=String(id);state.subjectDbModuleId='';state.subjectDbUnitId='';render();};
  window.subjectDbSelectModule=function(id){state.subjectDbModuleId=String(id);state.subjectDbUnitId='';render();};
  window.subjectDbSelectUnit=function(id){state.subjectDbUnitId=String(id);render();};

  window.subjectDbOpenCreate=function(kind,parentId=''){
    state.modal={kind:'subject-db-create',entity:kind,parentId:String(parentId||'')};render();
  };
  window.subjectDbClose=function(){state.modal=null;render();};

  window.subjectDbSubmit=async function(event){
    event.preventDefault();
    const form=event.target;const kind=form.dataset.entity;const subject=selectedSubject();
    try{
      if(kind==='subject'){
        await window.MAM_SUPABASE.saveSubject({academicLevelId:form.level.value,code:form.code.value,name:form.name.value,active:true});
      }else if(kind==='module'){
        await window.MAM_SUPABASE.saveModule({subjectId:subject.dbId,code:form.code.value,name:form.name.value,position:form.position.value,active:true});
      }else if(kind==='unit'){
        const module=modules().find(m=>String(m.id)===String(form.moduleId.value));
        await window.MAM_SUPABASE.saveChapter({subjectId:subject.dbId,moduleId:module.dbId,code:form.code.value,name:form.name.value,position:form.position.value,active:true});
      }else if(kind==='concept'){
        await window.MAM_SUPABASE.saveConcept({unitId:Number(form.unitId.value),name:form.name.value,description:form.description.value,learningObjective:form.objective.value,active:true});
      }
      state.modal=null;
      const catalog=await window.MAM_SUPABASE.getAcademicCatalog(true);applyAcademicCatalog(catalog);render();toast(`${kind[0].toUpperCase()+kind.slice(1)} created.`);
    }catch(error){toast(error?.message||'Record could not be created.');}
  };

  window.subjectDbToggle=async function(table,id,current){
    try{await window.MAM_SUPABASE.setCatalogActive(table,id,!current);const catalog=await window.MAM_SUPABASE.getAcademicCatalog(true);applyAcademicCatalog(catalog);render();toast(!current?'Record activated.':'Record archived.');}
    catch(error){toast(error?.message||'Record could not be updated.');}
  };

  function statusPill(active){return `<span class="db-status ${active?'active':'archived'}">${active?'Active':'Archived'}</span>`;}
  function actionButton(label,handler,kind='edit'){return `<button class="db-icon-btn ${kind}" type="button" title="${esc(label)}" onclick="${handler}">${kind==='archive'?'▣':kind==='activate'?'↺':'✎'}</button>`;}

  function renderSubjectsDatabase(){
    const subject=selectedSubject();
    const allModules=subjectModules(subject);const allUnits=subjectUnits(subject);
    const subjectConcepts=concepts().filter(c=>allUnits.some(u=>u.id===c.unitId));
    const selectedModule=allModules.find(m=>String(m.id)===String(state.subjectDbModuleId))||allModules.find(m=>m.active!==false)||allModules[0]||null;
    const moduleUnits=selectedModule?allUnits.filter(u=>String(u.moduleId)===String(selectedModule.id)):[];
    const selectedUnit=moduleUnits.find(u=>String(u.id)===String(state.subjectDbUnitId))||moduleUnits.find(u=>u.active!==false)||moduleUnits[0]||null;
    const visibleConcepts=selectedUnit?unitConcepts(selectedUnit.id):[];
    const subjectOptions=data.subjects.map(s=>`<option value="${s.id}" ${subject?.id===s.id?'selected':''}>${esc(s.code)} - ${esc(s.name)}${s.active===false?' (Archived)':''}</option>`).join('');

    return `${pageHead('Academic catalogue','Subjects','Manage subjects, modules, units and concepts in a compact database-style workspace.',`<button class="btn" onclick="subjectDbOpenCreate('subject')">+ Create Subject</button>`)}
    <section class="db-subject-toolbar">
      <div class="db-subject-picker"><label>Subject</label><select onchange="subjectDbSelectSubject(this.value)">${subjectOptions}</select></div>
      <div class="db-kpis">
        <div class="db-kpi"><span>Modules</span><strong>${allModules.length}</strong><small>Active: ${activeCount(allModules)}</small></div>
        <div class="db-kpi"><span>Units</span><strong>${allUnits.length}</strong><small>Active: ${activeCount(allUnits)}</small></div>
        <div class="db-kpi"><span>Concepts</span><strong>${subjectConcepts.length}</strong><small>Active: ${activeCount(subjectConcepts)}</small></div>
        <div class="db-kpi"><span>Questions</span><strong>${questionCountForSubject(subject)}</strong><small>Active question bank</small></div>
      </div>
    </section>
    ${subject?`${renderModulesTable(subject,allModules)}${renderUnitsTable(selectedModule,moduleUnits)}${renderConceptsTable(selectedModule,selectedUnit,visibleConcepts)}`:'<section class="panel empty">No subjects configured.</section>'}
    ${renderDbModal(subject,selectedModule,selectedUnit)}`;
  }

  function renderModulesTable(subject,rows){
    return `<section class="db-section"><div class="db-section-head"><div><h2>Modules</h2><p>Manage modules under ${esc(subject.code)}.</p></div><button class="btn small" onclick="subjectDbOpenCreate('module')">+ Add Module</button></div><div class="table-wrap"><table class="data-table db-table"><thead><tr><th>#</th><th>Module Code</th><th>Module Name</th><th>Units</th><th>Concepts</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map((m,i)=>{const units=data.chapters.filter(u=>String(u.moduleId)===String(m.id));const cc=concepts().filter(c=>units.some(u=>u.id===c.unitId)).length;return `<tr class="${String(state.subjectDbModuleId||'')===String(m.id)?'db-selected-row':''}"><td>${i+1}</td><td><button class="db-code" onclick="subjectDbSelectModule('${m.id}')">${esc(m.code)}</button></td><td><button class="db-row-link" onclick="subjectDbSelectModule('${m.id}')">${esc(m.name)}</button></td><td>${units.length}</td><td>${cc}</td><td>${statusPill(m.active!==false)}</td><td><div class="db-actions">${actionButton(m.active?'Archive':'Activate',`subjectDbToggle('subject_modules',${m.dbId},${m.active})`,m.active?'archive':'activate')}</div></td></tr>`}).join('')||'<tr><td colspan="7" class="muted">No Modules configured.</td></tr>'}</tbody></table></div></section>`;
  }

  function renderUnitsTable(module,rows){
    return `<section class="db-section"><div class="db-section-head"><div><h2>Units</h2><p>${module?`Manage units under ${esc(module.code)} - ${esc(module.name)}.`:'Select a Module to view its Units.'}</p></div>${module?`<button class="btn small" onclick="subjectDbOpenCreate('unit','${module.id}')">+ Add Unit</button>`:''}</div>${module?`<div class="db-context-chip">Module: <strong>${esc(module.code)} - ${esc(module.name)}</strong></div><div class="table-wrap"><table class="data-table db-table units"><thead><tr><th>#</th><th>Unit Code</th><th>Unit Name</th><th>Concepts</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map((u,i)=>`<tr class="${String(state.subjectDbUnitId||'')===String(u.id)?'db-selected-row':''}"><td>${i+1}</td><td><button class="db-code blue" onclick="subjectDbSelectUnit('${u.id}')">${esc(u.code)}</button></td><td><button class="db-row-link" onclick="subjectDbSelectUnit('${u.id}')">${esc(u.name)}</button></td><td>${unitConcepts(u.id).length}</td><td>${statusPill(u.active!==false)}</td><td><div class="db-actions">${actionButton(u.active?'Archive':'Activate',`subjectDbToggle('chapters',${u.dbId},${u.active})`,u.active?'archive':'activate')}</div></td></tr>`).join('')||'<tr><td colspan="6" class="muted">No Units configured.</td></tr>'}</tbody></table></div>`:'<div class="empty">No Module selected.</div>'}</section>`;
  }

  function renderConceptsTable(module,unit,rows){
    return `<section class="db-section"><div class="db-section-head"><div><h2>Concepts</h2><p>${unit?`Manage concepts under ${esc(unit.code)} - ${esc(unit.name)}.`:'Select a Unit to view its Concepts.'}</p></div>${unit?`<button class="btn small" onclick="subjectDbOpenCreate('concept','${unit.id}')">+ Add Concept</button>`:''}</div>${unit?`<div class="db-context-row"><span class="db-context-chip">Module: <strong>${esc(module?.code||'')}</strong></span><span class="db-context-chip">Unit: <strong>${esc(unit.code)} - ${esc(unit.name)}</strong></span></div><div class="table-wrap"><table class="data-table db-table concepts"><thead><tr><th>#</th><th>Concept Name</th><th>Description</th><th>Learning Objective</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows.map((c,i)=>`<tr><td>${i+1}</td><td><strong>${esc(c.name)}</strong></td><td>${esc(c.description)||'<span class="muted">—</span>'}</td><td>${esc(c.learningObjective)||'<span class="muted">—</span>'}</td><td>${statusPill(c.active!==false)}</td><td><div class="db-actions">${actionButton(c.active?'Archive':'Activate',`subjectDbToggle('concepts',${c.dbId},${c.active})`,c.active?'archive':'activate')}</div></td></tr>`).join('')||'<tr><td colspan="6" class="muted">No Concepts configured.</td></tr>'}</tbody></table></div>`:'<div class="empty">No Unit selected.</div>'}<div class="db-table-footer"><span>Showing all records</span><span>Archived records remain in the system.</span></div></section>`;
  }

  function renderDbModal(subject,module,unit){
    if(state.modal?.kind!=='subject-db-create') return '';
    const entity=state.modal.entity;const levelOptions=(data.academicLevels||[]).filter(l=>l.active!==false).map(l=>`<option value="${l.dbId||l.id}">${esc(l.code)} — ${esc(l.name)}</option>`).join('');
    let fields='';let title=`Add ${entity[0].toUpperCase()+entity.slice(1)}`;
    if(entity==='subject') fields=`<div class="field"><label>Academic level</label><select name="level" required>${levelOptions}</select></div><div class="field"><label>Subject code</label><input name="code" required></div><div class="field wide"><label>Subject name</label><input name="name" required></div>`;
    if(entity==='module') fields=`<div class="field"><label>Module code</label><input name="code" placeholder="DATA" required></div><div class="field"><label>Module no.</label><input name="position" type="number" min="1" required></div><div class="field wide"><label>Module name</label><input name="name" required></div>`;
    if(entity==='unit') fields=`<input type="hidden" name="moduleId" value="${esc(state.modal.parentId||module?.id||'')}"><div class="field"><label>Unit code</label><input name="code" required></div><div class="field"><label>Unit no.</label><input name="position" type="number" min="1" required></div><div class="field wide"><label>Unit name</label><input name="name" required></div>`;
    if(entity==='concept') fields=`<input type="hidden" name="unitId" value="${esc(state.modal.parentId||unit?.dbId||'')}"><div class="field wide"><label>Concept name</label><input name="name" required></div><div class="field wide"><label>Description</label><textarea name="description" rows="3"></textarea></div><div class="field wide"><label>Learning objective</label><textarea name="objective" rows="3"></textarea></div>`;
    return `<div class="modal-backdrop" onclick="if(event.target===this)subjectDbClose()"><div class="modal"><div class="section-head"><div><span class="eyebrow">Academic catalogue</span><h2>${title}</h2></div><button class="btn small" type="button" onclick="subjectDbClose()">Close</button></div><form class="form-grid" data-entity="${entity}" onsubmit="subjectDbSubmit(event)">${fields}<div class="wide modal-actions"><button class="btn" type="button" onclick="subjectDbClose()">Cancel</button><button class="btn primary" type="submit">Save ${entity}</button></div></form></div></div>`;
  }
})();
