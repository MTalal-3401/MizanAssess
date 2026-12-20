/* MizanAssess teacher-only OCR UI. External script to allow CI syntax validation. */
(function(){
  'use strict';
  const el=id=>document.getElementById(id);
  const client=window.supabaseClient;
  let verified=false,selected=null,busy=false,previewUrl=null;
  function notice(value,error=false){el('status').textContent=value;el('status').className=error?'notice error':'';}
  function enabled(){el('transcribe').disabled=!verified||!selected||busy;}
  async function requireTeacher(){
    try{
      if(!client)throw new Error('Authentication service unavailable.');
      const {data,error}=await client.auth.getUser();
      if(error||!data?.user)throw new Error('Please sign in to MizanAssess with your teacher account first.');
      const profile=await client.from('profiles').select('role,active').eq('user_id',data.user.id).maybeSingle();
      if(profile.error||!profile.data?.active||!['teacher','admin'].includes(profile.data.role)){
        throw new Error('The OCR Lab is available only to active teachers and administrators.');
      }
      verified=true;
      el('auth').textContent='Teacher session verified. Ready to transcribe.';
    }catch(err){
      verified=false;el('auth').innerHTML='';
      el('auth').append(document.createTextNode((err.message||'Sign-in required.')+' '));
      const link=document.createElement('a');link.href='/';link.textContent='Open LMS sign-in';el('auth').append(link);
    }
    enabled();
  }
  el('photo').addEventListener('change',event=>{
    const file=event.target.files?.[0]||null;
    selected=null;
    if(previewUrl){URL.revokeObjectURL(previewUrl);previewUrl=null}
    el('preview').style.display='none';
    if(file){
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>8*1024*1024){
        notice('Select a JPEG, PNG or WebP image smaller than 8 MB.',true);event.target.value='';
      }else{
        selected=file;previewUrl=URL.createObjectURL(file);
        el('preview').src=previewUrl;el('preview').style.display='block';
        el('photoDetails').textContent=file.name+' · '+(file.size/1048576).toFixed(2)+' MB';
        notice('');
      }
    }
    enabled();
  });
  function asDataUrl(file){return new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(Error('Unable to read the selected photograph.'));
    reader.readAsDataURL(file);
  })}
  el('transcribe').addEventListener('click',async()=>{
    if(!selected||!verified||busy)return;
    busy=true;enabled();notice('Reading handwriting…');
    const start=performance.now();
    try{
      const imageDataUrl=await asDataUrl(selected);
      const {data,error}=await client.functions.invoke('ocr-lab',{body:{imageDataUrl}});
      if(error){
        let message=error.message||'OCR service failed.';
        try{const response=error.context;const body=await response?.json?.();if(body?.error)message=body.error}catch{}
        throw Error(message);
      }
      if(!data?.transcript)throw Error(data?.error||'OCR returned no readable text.');
      el('transcript').value=data.transcript;
      el('modelDetails').textContent='Model: '+(data.model||'Configured OCR model')+
        ' · '+(data.inputTokens??'—')+' input / '+(data.outputTokens??'—')+
        ' output tokens · '+((performance.now()-start)/1000).toFixed(1)+' s'+
        (Number.isFinite(Number(data.estimatedCostUsd))
          ? ' · Approx. USD '+Number(data.estimatedCostUsd).toFixed(4)
          : '');
      notice('Transcription completed. Review the text against the original.');
    }catch(e){notice(e?.message||'OCR could not complete.',true)}
    finally{busy=false;enabled()}
  });
  el('copy').addEventListener('click',async()=>{
    const text=el('transcript').value;
    if(!text)return notice('There is no text to copy.',true);
    try{await navigator.clipboard.writeText(text);notice('Transcription copied.')}
    catch{el('transcript').focus();el('transcript').select();notice('Text selected. Press Ctrl+C to copy.')}
  });
  el('save').addEventListener('click',()=>{
    const text=el('transcript').value;if(!text)return notice('There is no text to save.',true);
    const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='MizanAssess-handwriting-transcript.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  window.addEventListener('beforeunload',()=>{if(previewUrl)URL.revokeObjectURL(previewUrl)});
  requireTeacher();
})();
