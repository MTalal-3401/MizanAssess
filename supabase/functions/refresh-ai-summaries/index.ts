import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { generatePerformanceSummary } from "../_shared/performance-summary.ts";

type RefreshJob = { id: number; student_id: string; subject_id: number | null; attempts: number };

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status });
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let mismatch = 0;
  for (let index = 0; index < left.length; index += 1) mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return mismatch === 0;
}

export default {
  async fetch(request: Request) {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) return json({ error: "Refresh service is unavailable." }, 503);

    const suppliedToken = request.headers.get("x-mam-summary-token")?.trim() ?? "";
    if (!suppliedToken || suppliedToken.length > 256) return json({ error: "Unauthorized." }, 401);
    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: secretRow, error: secretError } = await admin
      .from("system_service_secrets")
      .select("secret_hash")
      .eq("name", "ai_summary_refresh")
      .eq("active", true)
      .maybeSingle();
    if (secretError || !secretRow?.secret_hash) return json({ error: "Refresh service is unavailable." }, 503);
    if (!constantTimeEqual(await sha256(suppliedToken), String(secretRow.secret_hash))) return json({ error: "Unauthorized." }, 401);

    const { data: claimed, error: claimError } = await admin.rpc("claim_ai_summary_refresh_jobs", { p_limit: 20 });
    if (claimError) {
      console.error("AI summary refresh claim failed", { code: claimError.code });
      return json({ error: "Refresh jobs could not be claimed." }, 500);
    }
    const jobs = (Array.isArray(claimed) ? claimed : []) as RefreshJob[];
    let completed = 0;
    let failed = 0;
    let generated = 0;
    let cached = 0;

    for (const job of jobs) {
      try {
        const result = await generatePerformanceSummary(admin, job.student_id, job.subject_id == null ? null : Number(job.subject_id));
        if (result.cached) cached += 1;
        else if (!result.insufficientData) generated += 1;
        const done = await admin.rpc("complete_ai_summary_refresh_job", { p_job_id: Number(job.id) });
        if (done.error) throw done.error;
        completed += 1;
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message.slice(0, 500) : "Unknown refresh error";
        const retry = await admin.rpc("fail_ai_summary_refresh_job", { p_job_id: Number(job.id), p_error: message });
        if (retry.error) console.error("AI summary retry bookkeeping failed", { code: retry.error.code, jobId: job.id });
        console.error("AI summary refresh job failed", { jobId: job.id, studentId: job.student_id, subjectId: job.subject_id, error: message });
      }
    }

    return json({ claimed: jobs.length, completed, failed, generated, cached });
  },
};
