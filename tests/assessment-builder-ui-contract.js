const fs=require('fs');
const html=fs.readFileSync('index.html','utf8');
const js=fs.readFileSync('assets/js/assessment-builder-ui.js','utf8');
const css=fs.readFileSync('assets/css/assessment-builder-ui.css','utf8');
function must(condition,message){if(!condition){console.error(message);process.exit(1)}}
must(html.includes('assets/js/assessment-builder-ui.js'),'assessment builder UI script not loaded');
must(html.includes('assets/css/assessment-builder-ui.css'),'assessment builder UI stylesheet not loaded');
must(js.includes('Assessment settings'),'assessment settings section missing');
must(js.includes('Students assigned automatically'),'automatic assignment summary missing');
must(js.includes('Eligible Question Bank'),'eligible Question Bank section missing');
must(js.includes('Search units...'),'Unit search missing');
must(js.includes('Browse questions'),'question browsing flow missing');
must(js.includes("saveAssessmentLive()"),'existing save workflow not preserved');
must(css.includes('.assessment-builder-redesign'),'builder redesign styles missing');
console.log('Assessment builder UI contract passed.');
