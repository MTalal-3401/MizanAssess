import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
const read=p=>readFileSync(p,'utf8');
test('no provider, mock mode, OCR or AI worker is deployed',()=>{
 for(const slug of ['mark-attempt','transcribe-attempt','ocr-lab','generate-ai-summary','generate-teacher-student-summary','refresh-ai-summaries'])
  assert.equal(existsSync('supabase/functions/'+slug),false,slug);
 assert.equal(existsSync('ocr-lab.html'),false);
 const runtime=['index.html','assets/js/runtime-config.js','assets/js/app.js','assets/js/supabase-service.js','assets/js/assessments-ui.js','assets/js/student-attempts-ui.js','assets/js/student-subject-ui.js'].map(read).join('\n');
 assert.doesNotMatch(runtime,/MOCK_AI_ENABLED|requestAiAttemptMarking|runAiAttemptMarking|Generate AI report|data-mam-insight-refresh|AI performance feedback|ocr-lab\.html/);
});
test('manual review requires examiner input rather than prefilled proposals',()=>{
 const app=read('assets/js/app.js');
 assert.match(app,/teacherAwardedMarks\?\?''/);
 assert.match(app,/id="mark-\$\{q.id\}"[^>]*required/);
 assert.match(app,/Publish final result/);
 assert.doesNotMatch(app,/aiAwardedMarks|aiFeedback|aiReport/);
 const migration=read('supabase/migrations/20261220120000_disable_legacy_study_practice_interfaces.sql');
 assert.match(migration,/drop trigger if exists trg_attempt_ai_summary_refresh/);
 assert.match(migration,/revoke execute on function.*service_role/);
});
