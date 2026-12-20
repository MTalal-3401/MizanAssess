'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {File}=require('node:buffer');

const code=fs.readFileSync('assets/js/answer-upload-upgrades.js','utf8');
const service=fs.readFileSync('assets/js/supabase-service.js','utf8');
const app=fs.readFileSync('assets/js/app.js','utf8');
const redesigned=fs.readFileSync('assets/js/student-assessment-experience-ui.js','utf8');
const index=fs.readFileSync('index.html','utf8');
const css=fs.readFileSync('assets/css/answer-upload-upgrades.css','utf8');
const migration=fs.readFileSync('supabase/migrations/20261218121000_expand_attempt_upload_allowance.sql','utf8');
const ocrPage=fs.readFileSync('ocr-lab.html','utf8');
const ocrClient=fs.readFileSync('assets/js/teacher-ocr-lab.js','utf8');
const ocrEdge=fs.readFileSync('supabase/functions/ocr-lab/index.ts','utf8');
const teacherPage=fs.readFileSync('assets/js/assessments-ui.js','utf8');
const originalModel=fs.readFileSync('supabase/functions/_shared/openai-config.ts','utf8');
const mainMarker=fs.readFileSync('supabase/functions/mark-attempt/index.ts','utf8');
const mainOcr=fs.readFileSync('supabase/functions/transcribe-attempt/index.ts','utf8');

assert(index.includes('assets/js/answer-upload-upgrades.js'));
assert(index.includes('assets/css/answer-upload-upgrades.css'));
assert(index.indexOf('answer-upload-upgrades.js')<index.indexOf('supabase-service.js'));
assert(css.includes('.attempt-upload-usage'));
assert(service.includes('await window.MAM_UPLOADS.optimizeAnswerPage(originalFile)'));
assert(service.includes('window.MAM_UPLOADS.checkAllowance'));
assert(service.includes('savedBytes: Number(optimized.savedBytes || 0)'));
assert(service.includes("p_original_name: String(originalFile.name"));
assert(app.includes('window.MAM_UPLOADS?.existingBytes(state.exam)'));
assert(app.includes('window.MAM_UPLOADS?.renderUsage(state.exam)'));
assert(redesigned.includes('window.MAM_UPLOADS?.renderUsage(state.exam)'));
assert(!/maximum 3 files for this question|files.length>=3|current.length\+selected.length>3/.test(app+redesigned));
assert(!/maximum of three files|v_question_file_count/.test(migration));
assert(migration.includes('104857600'),'Per assessment limit must be 100 MiB.');
assert(migration.includes('10485760'),'Individual-file limit must remain 10 MiB.');
assert(migration.includes('auth.uid()'),'Student ownership must remain checked.');
assert(migration.includes('SECURITY DEFINER')&&migration.includes('search_path TO'),
  'Existing security-definer hardening must survive.');
assert(migration.includes('public.audit_events'),'Uploading must remain auditable.');
assert(index.includes('assets/js/app.js')&&index.includes('student-assessment-experience-ui.js'));
assert(teacherPage.includes('href="/ocr-lab.html"'));
assert(ocrPage.includes('assets/js/teacher-ocr-lab.js'));
assert(ocrClient.includes("client.functions.invoke('ocr-lab'"));
assert(ocrPage.includes('assets/js/supabase-config.js'));
assert(ocrClient.includes("['teacher','admin']"));
assert(ocrClient.includes('readAsDataURL'));
assert(ocrPage.includes('Save as .txt'));
assert(ocrEdge.includes('withSupabase({auth:"user"}'));
assert(ocrEdge.includes('["teacher","admin"].includes(p.data.role)'));
assert(ocrEdge.includes('getOpenAIConfig()'),'OCR tool must use current configured model.');
assert(ocrEdge.includes('store:false'),'OCR must not store provider responses.');
assert(ocrEdge.includes('reserve_ai_budget')&&ocrEdge.includes('finalize_ai_usage'));
assert(!ocrEdge.includes('model = String(data?.model'),'OCR must not override LMS model choice.');
assert(!ocrEdge.includes('storage.from('),'OCR tester must not persist images.');
assert(originalModel.includes('gpt-6.1-terra'),'Production model must remain unchanged.');
assert(mainMarker.includes('getOpenAIConfig()')&&mainOcr.includes('OPENAI_OCR_PRIMARY_MODEL'),
  'Original production OCR and marking pipelines must remain unchanged.');

const MiB=1024*1024;
let drawCalls=0;
const ctx={window:null,File,Blob,Buffer,console,URL:class URL {},
  createImageBitmap:async()=>({width:4000,height:3000,close(){}}),
  document:{createElement:()=>({width:0,height:0,getContext(){return{
    fillRect(){},drawImage(){drawCalls++},set fillStyle(v){},set imageSmoothingEnabled(v){},
    set imageSmoothingQuality(v){}
  }},toBlob(callback){callback(new Blob([Buffer.alloc(1300000)],{type:'image/jpeg'}));}})}
};
ctx.window=ctx;
vm.createContext(ctx);
vm.runInContext(code,ctx,{filename:'answer-upload-upgrades.js'});
const up=ctx.MAM_UPLOADS;
assert(up&&typeof up.optimizeAnswerPage==='function');
assert.equal(up.attemptLimitBytes,100*MiB);
assert.equal(up.perFileLimitBytes,10*MiB);
assert.equal(up.existingBytes({files:[
  {sizeBytes:MiB,deletedAt:null},{sizeBytes:2*MiB,deletedAt:'deleted'}, {sizeBytes:3*MiB}
]}),4*MiB);
assert.doesNotThrow(()=>up.checkAllowance(99*MiB,MiB));
assert.throws(()=>up.checkAllowance(99*MiB,MiB+1),/100 MB/);
assert.match(up.renderUsage({files:[{sizeBytes:2*MiB}]}),/2.0 \/ 100 MB/);
(async()=>{
  const photo=new File([Buffer.alloc(4*MiB)],'handwriting.png',{type:'image/png'});
  const optimized=await up.optimizeAnswerPage(photo);
  assert(optimized.compressed,'Large photo should be compressed in browser.');
  assert(optimized.file.size<photo.size);
  assert.equal(optimized.file.type,'image/jpeg');
  assert.equal(optimized.originalBytes,photo.size);
  assert(drawCalls>0,'Image canvas must be used.');
  const small=new File([Buffer.alloc(200000)],'small.jpg',{type:'image/jpeg'});
  const kept=await up.optimizeAnswerPage(small);
  assert(!kept.compressed&&kept.file===small);
  const pdf=new File([Buffer.alloc(600000)],'page.pdf',{type:'application/pdf'});
  const pdfKept=await up.optimizeAnswerPage(pdf);
  assert(!pdfKept.compressed&&pdfKept.file===pdf);
  await assert.rejects(up.optimizeAnswerPage(new File([Buffer.alloc(100)],'invalid.svg',{type:'image/svg+xml'})),/PDF, JPEG/);
  console.log('Upload + OCR lab: 100MB allowance, no page cap, compression, PDF pass-through, teacher auth and unchanged models passed.');
})().catch(e=>{console.error(e);process.exitCode=1});