'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const html=fs.readFileSync('ocr-lab.html','utf8');
const js=fs.readFileSync('assets/js/teacher-ocr-lab.js','utf8');

assert.equal((html.match(/<\/html>/gi)||[]).length,1,'OCR Lab HTML must close exactly once.');
assert.equal((html.match(/<\/script>/gi)||[]).length,4,'Only the SDK, runtime config, client config, and UI scripts may load.');
assert(html.indexOf('runtime-config.js')<html.indexOf('supabase-config.js'),'Runtime config must load first');
assert.match(html,/<script src="\/assets\/js\/teacher-ocr-lab\.js"><\/script>/);
assert(!html.slice(html.indexOf('</html>')+7).trim(),'No content must remain after closing HTML.');
assert(!/<script>(?!\s*<\/script>)/i.test(html),'No unvalidated inline OCR scripts.');
assert(html.includes('GPT-6.3 Astra'),'OCR Lab must disclose the tested model.');
new vm.Script(js,{filename:'teacher-ocr-lab.js'});

function harness(role='teacher') {
  const nodes=new Map();
  function node(id){
    if(nodes.has(id))return nodes.get(id);
    const obj={id,listeners:{},value:'',textContent:'',innerHTML:'',disabled:id==='transcribe',style:{},
      addEventListener(name,fn){this.listeners[name]=fn},
      append(x){this.textContent+=(x.textContent||'')},
      focus(){},select(){},click(){},
      set src(value){this._src=value},
      get src(){return this._src}};
    nodes.set(id,obj);return obj;
  }
  let requests=0,urls=0;
  const authUser={id:'sample-teacher-uuid'};
  const supabaseClient={
    auth:{async getUser(){return {data:{user:authUser},error:null}}},
    from(table){
      assert.equal(table,'profiles');
      return {
        select(columns){
          assert.equal(columns,'role,active');
          return {eq(field,value){
            assert.equal(field,'user_id');assert.equal(value,authUser.id);
            return {async maybeSingle(){return {data:{role,active:true},error:null}}};
          }};
        }
      };
    },
    functions:{async invoke(name,options){
      assert.equal(name,'ocr-lab');
      assert.match(options.body.imageDataUrl,/^data:image\/jpeg;base64,/);
      requests++;
      return {data:{model:'gpt-6.3-astra',transcript:'Debit: 1,240\nCredit: 1,240',
        inputTokens:1250,outputTokens:70,estimatedCostUsd:0.0128},error:null};
    }}
  };
  const ctx={console,window:null,document:{getElementById:node,createTextNode:text=>({textContent:text}),createElement:tag=>({tagName:tag,href:'',textContent:''})},
    supabaseClient,
    URL:{createObjectURL(){return 'blob:preview-'+(++urls)},revokeObjectURL(){}},
    performance:{now(){return 1250}},
    FileReader:class FileReader{
      readAsDataURL(){this.result='data:image/jpeg;base64,QUJD';this.onload?.()}
    },
    navigator:{clipboard:{async writeText(){}}},
    setTimeout(){},Blob,Error};
  ctx.window=ctx;
  ctx.addEventListener=()=>{};
  vm.createContext(ctx);
  vm.runInContext(js,ctx,{filename:'teacher-ocr-lab.js'});
  return {node,requests:()=>requests,ctx};
}

(async()=>{
  const h=harness();
  // Authentication runs asynchronously; flush Promise continuations.
  for(let i=0;i<8;i++)await Promise.resolve();
  assert.match(h.node('auth').textContent,/Teacher session verified/);
  assert.equal(h.node('transcribe').disabled,true,'No file selected yet.');
  const file={name:'test-handwriting.jpg',size:1228800,type:'image/jpeg'};
  h.node('photo').listeners.change({target:{files:[file],value:'sample'}});
  assert.equal(h.node('preview').style.display,'block','Selecting an image must display preview.');
  assert.match(h.node('photoDetails').textContent,/test-handwriting\.jpg/);
  assert.equal(h.node('transcribe').disabled,false,'Teacher can begin OCR after picking an image.');
  await h.node('transcribe').listeners.click();
  assert.equal(h.node('transcribe').disabled,false,'Button must re-enable after OCR.');
  assert.equal(h.node('transcript').value,'Debit: 1,240\nCredit: 1,240');
  assert.match(h.node('modelDetails').textContent,/gpt-6\.3-astra/);
  assert.match(h.node('modelDetails').textContent,/0\.0128/);
  assert.equal(h.requests(),1);
  assert.match(h.node('status').textContent,/Transcription completed/);
  const nonTeacher=harness('student');
  for(let i=0;i<8;i++)await Promise.resolve();
  assert.equal(nonTeacher.node('transcribe').disabled,true,'Students must never be able to run the teacher OCR Lab.');
  assert.match(nonTeacher.node('auth').textContent,/active teachers and administrators/);
  console.log('OCR Lab startup verified: teacher session, file preview, Astra transcription, cost and role guard.');
})().catch(error=>{console.error(error);process.exitCode=1;});
