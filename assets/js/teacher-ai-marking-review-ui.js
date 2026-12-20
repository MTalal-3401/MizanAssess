/* Teacher-facing AI marking quality review. */
(function(){
  'use strict';

  const service=window.MAM_SUPABASE;
  const esc=(value='')=>typeof window.h==='function'?window.h(value):String(value??'');

  if(service&&typeof service.listAssessmentAttempts==='function'){
    const baseList=service.listAssessmentAttempts.bind(service);
    service.listAssessmentAttempts=async function listAssessmentAttemptsWithAiMetadata(){
      const attempts=await baseList();
      const db=window.supabaseClient;
      if(!db||!attempts.length)return attempts;
      // listAssessmentAttempts exposes the public UUID as `id` and the numeric
      // attempts primary key as `dbId`. AI metadata is stored against the numeric
      // primary key, so enrich by dbId rather than trying to coerce the UUID.
      const ids=attempts.map(item=>Number(item.dbId)).filter(Number.isFinite);
      if(!ids.length)return attempts;
      // Keep IN filters small as attempt history grows; long URL queries can fail.
      const rows=[];
      for(let i=0;i<ids.length;i+=100){
        const {data:batch,error}=await db.from('attempts')
          .select('id, ai_marked_at').in('id',ids.slice(i,i+100));
        if(error){console.warn('MizanAssess AI review metadata warning:',error.message);continue;}
        rows.push(...(batch||[]));
      }
      const byId=new Map(rows.map(row=>[String(row.id),row]));
      return attempts.map(item=>{
        const row=byId.get(String(item.dbId));
        return row?{...item,aiMarkedAt:row.ai_marked_at||null}:item;
      });
    };
  }

  const baseRenderTeacherAttempt=typeof window.renderTeacherAttempt==='function'?window.renderTeacherAttempt:null;
  if(baseRenderTeacherAttempt){
    window.renderTeacherAttempt=function renderTeacherAttemptWithAiQualityBanner(){
      const content=baseRenderTeacherAttempt();
      const attempt=state.attemptDetail?.attempt;
      if(!attempt?.aiMarkedAt)return content;
      const report=attempt.aiReport||{};
      const banner=`<section class="panel ai-quality-banner"><div><span class="eyebrow">AI marking quality review</span><h2>Check the AI against the student's work</h2><p>Review every question below. The teacher view includes the exact saved question, student response, model answer/marking scheme, AI-recommended marks, feedback and confidence. You remain the final academic reviewer.</p></div><div class="ai-quality-meta"><span>AI marked</span><strong>${esc(fmt(attempt.aiMarkedAt))}</strong>${report.reviewRequired?'<span class="status pending">Review requested</span>':'<span class="status accepted">AI report complete</span>'}</div></section>`;
      return banner+content;
    };
  }
})();
