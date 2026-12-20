import { getOpenAIConfig } from "./openai-config.ts";
import { buildHierarchicalLearningEvidence } from "./hierarchical-learning-evidence.ts";

export type SummaryContent={summary:string;trend:string;strongest_area:string;priority_area:string;next_action:string};
export class PerformanceSummaryError extends Error{status:number;code:string;constructor(status:number,code:string,message:string){super(message);this.status=status;this.code=code;}}

async function sha256(value:string){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");}
function outputText(response:any){if(typeof response?.output_text==="string"&&response.output_text.trim())return response.output_text;for(const item of Array.isArray(response?.output)?response.output:[])for(const part of Array.isArray(item?.content)?item.content:[]){if(part?.type==="refusal")throw new PerformanceSummaryError(422,"ai_refused","A performance summary could not be generated from the available results.");if(part?.type==="output_text"&&typeof part.text==="string"&&part.text.trim())return part.text;}throw new PerformanceSummaryError(502,"invalid_ai_response","The AI summary service returned no readable result.");}
function validateSummary(value:unknown):asserts value is SummaryContent{if(!value||typeof value!=="object")throw new PerformanceSummaryError(502,"invalid_ai_summary","The AI summary was not valid.");for(const field of ["summary","trend","strongest_area","priority_area","next_action"] as const)if(typeof(value as any)[field]!=="string"||!(value as any)[field].trim())throw new PerformanceSummaryError(502,"invalid_ai_summary","The AI summary was incomplete.");}
function summarySchema(){const s={type:"string",minLength:1,maxLength:1200};return{type:"object",additionalProperties:false,required:["summary","trend","strongest_area","priority_area","next_action"],properties:{summary:s,trend:s,strongest_area:s,priority_area:s,next_action:s}};}
function average(items:any[]){return items.length?Math.round((items.reduce((t,r)=>t+Number(r.percent||0),0)/items.length)*100)/100:null;}
function safeArea(row:any){return row?{id:row.id,code:row.code||"",name:row.name||"",weightedAveragePercent:row.weightedAveragePercent,questions:row.questions}:null;}

export async function generatePerformanceSummary(admin:any,studentId:string,requestedSubjectId:number|null,options:{includeChildSummaries?:boolean}={}){
  let performance:any;
  try{performance=await buildHierarchicalLearningEvidence(admin,studentId,requestedSubjectId);}catch(error){console.error("Hierarchical performance query failed",error);throw new PerformanceSummaryError(500,"performance_query_failed","Performance data could not be loaded.");}
  if(!performance)return{cached:false,insufficientData:false,content:{summary:"There is not yet a scored assessment in this scope, so your current record is an early learning profile rather than a measured performance trend.",trend:"A performance trend will develop as assessed work is completed.",strongest_area:"Your strongest assessed area has not yet been established.",priority_area:"Build the first evidence point by completing the next available assessment.",next_action:"Continue with the released Study Text and complete the next available assessment. Your AI insight will become more specific after each new result."},performance:{scope:requestedSubjectId==null?"overall":"subject",subjectId:requestedSubjectId,assessmentCount:0,provisionalCount:0,weightedAveragePercent:null,questionEvidenceCount:0,subjects:[],modules:[],units:[],concepts:[],recentAttempts:[]},generatedAt:new Date().toISOString(),message:"Initial summary created from the learning evidence currently available."};
  const chronological=[...(performance.recentAttempts||[])].sort((a,b)=>String(a.resultAt||"").localeCompare(String(b.resultAt||"")));
  performance.recentThreeAveragePercent=average(chronological.slice(-3));
  performance.precedingThreeAveragePercent=average(chronological.slice(Math.max(0,chronological.length-6),Math.max(0,chronological.length-3)));

  const childSummaries:any[]=[];
  if(requestedSubjectId==null&&options.includeChildSummaries!==false){
    for(const subject of performance.subjects||[]){
      try{
        const child=await generatePerformanceSummary(admin,studentId,Number(subject.id),{includeChildSummaries:false});
        if(!child.insufficientData&&child.content)childSummaries.push({subjectId:Number(subject.id),subjectCode:subject.code||"",subjectName:subject.name||"",summary:child.content,sourceFingerprint:child.sourceFingerprint||null});
      }catch(error){console.warn("Subject summary unavailable for overall synthesis",{studentId,subjectId:subject.id,error:error instanceof Error?error.message:"unknown"});}
    }
  }

  const fingerprint=await sha256(JSON.stringify({version:"mam-performance-summary-v4-hierarchy",scope:performance.scope,subjectId:performance.subjectId,sourceRows:performance.sourceRows,childFingerprints:childSummaries.map(s=>[s.subjectId,s.sourceFingerprint])}));
  const summaryKind=requestedSubjectId==null?"student_overall":"student_subject";
  let cachedQuery=admin.from("ai_summaries").select("content, provider, model, created_at").eq("student_id",studentId).eq("summary_kind",summaryKind).eq("source_fingerprint",fingerprint).order("created_at",{ascending:false}).limit(1);
  cachedQuery=requestedSubjectId==null?cachedQuery.is("subject_id",null):cachedQuery.eq("subject_id",requestedSubjectId);
  const cachedResult=await cachedQuery.maybeSingle();if(cachedResult.error)throw new PerformanceSummaryError(500,"summary_cache_failed","The summary cache could not be checked.");
  if(cachedResult.data)return{cached:true,insufficientData:false,content:cachedResult.data.content,generatedAt:cachedResult.data.created_at,performance,sourceFingerprint:fingerprint,childSummaries};

  const safePerformance={
    scope:performance.scope,assessmentCount:performance.assessmentCount,provisionalCount:performance.provisionalCount,weightedAveragePercent:performance.weightedAveragePercent,recentThreeAveragePercent:performance.recentThreeAveragePercent,precedingThreeAveragePercent:performance.precedingThreeAveragePercent,questionEvidenceCount:performance.questionEvidenceCount,
    subjects:(performance.subjects||[]).slice(0,10),modules:(performance.modules||[]).slice(0,20),units:(performance.units||[]).slice(0,30),concepts:(performance.concepts||[]).slice(0,50),
    strongestUnits:(performance.strongestUnits||[]).map(safeArea),priorityUnits:(performance.priorityUnits||[]).map(safeArea),strongestConcepts:(performance.strongestConcepts||[]).map(safeArea),priorityConcepts:(performance.priorityConcepts||[]).map(safeArea),recentAttempts:performance.recentAttempts||[],
    subjectSummaries:childSummaries.map(s=>({subjectCode:s.subjectCode,subjectName:s.subjectName,summary:s.summary}))
  };
  const {apiKey,model,baseUrl}=getOpenAIConfig();
  const scopeInstruction=requestedSubjectId==null?"This is an overall student synthesis. Use the supplied subject summaries as secondary interpreted context, but treat the numeric database evidence as authoritative. Compare patterns across subjects and identify recurring strengths or weaknesses across Modules, Units and Concepts.":"This is a single-subject learning diagnosis. Identify specific Modules, Units and Concepts that are strong or need improvement when sufficient question evidence exists.";
  const response=await fetch(`${baseUrl}/responses`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${apiKey}`},body:JSON.stringify({model,store:false,reasoning:{effort:"low"},input:[{role:"developer",content:[{type:"input_text",text:`You are the academic performance analyst for MizanAssess. Use only the supplied authoritative LMS evidence. ${scopeInstruction} Never infer mastery from unassessed content. Always produce a useful student summary from whatever authoritative evidence is available, even when there is only one assessment or a small number of questions. With sparse evidence, describe what the evidence does show, explicitly qualify confidence, and give a practical next action instead of saying there is not enough data. A low score based on very few questions is limited evidence, so qualify conclusions where appropriate. Results marked provisional await teacher review and must not be presented as final. Do not invent scores, causes, personal traits, Modules, Units or Concepts. Return only the requested structured object.`}]},{role:"user",content:[{type:"input_text",text:JSON.stringify(safePerformance)}]}],text:{format:{type:"json_schema",name:"mam_performance_summary",strict:true,schema:summarySchema()}}})});
  const payload:any=await response.json().catch(()=>({}));if(!response.ok){console.error("OpenAI performance-summary request failed",{status:response.status,requestId:response.headers.get("x-request-id"),code:payload?.error?.code||null});throw new PerformanceSummaryError(502,"ai_summary_unavailable","The AI performance summary is temporarily unavailable.");}
  let content:unknown;try{content=JSON.parse(outputText(payload));}catch(error){if(error instanceof PerformanceSummaryError)throw error;throw new PerformanceSummaryError(502,"invalid_ai_summary","The AI performance summary could not be read.");}validateSummary(content);
  const insert=await admin.from("ai_summaries").insert({student_id:studentId,subject_id:requestedSubjectId,summary_kind:summaryKind,content,provider:"openai",model,source_fingerprint:fingerprint}).select("content, created_at").single();
  if(insert.error){if(insert.error.code==="23505"){let race=admin.from("ai_summaries").select("content, created_at").eq("student_id",studentId).eq("summary_kind",summaryKind).eq("source_fingerprint",fingerprint).limit(1);race=requestedSubjectId==null?race.is("subject_id",null):race.eq("subject_id",requestedSubjectId);const found=await race.maybeSingle();if(found.data)return{cached:true,insufficientData:false,content:found.data.content,generatedAt:found.data.created_at,performance,sourceFingerprint:fingerprint,childSummaries};}throw new PerformanceSummaryError(500,"summary_save_failed","The generated summary could not be saved.");}
  return{cached:false,insufficientData:false,content:insert.data.content,generatedAt:insert.data.created_at,performance,sourceFingerprint:fingerprint,childSummaries};
}
