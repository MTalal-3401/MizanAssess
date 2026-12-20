import { withSupabase } from "npm:@supabase/server@1.4.1";
import { generatePerformanceSummary, PerformanceSummaryError } from "../_shared/performance-summary.ts";
import { generateMcqPerformanceReport } from "../_shared/mcq-report.ts";

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status });
}

function positiveInteger(value: unknown) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function validUuid(value: unknown) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, ctx) => {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
    const callerId = ctx.userClaims?.id;
    if (!callerId) return json({ error: "Authentication is required." }, 401);

    try {
      const body = await request.json().catch(() => ({}));
      const requestedStudentId = body?.studentId;
      const requestedSubjectId = body?.subjectId == null || body?.subjectId === "" ? null : positiveInteger(body.subjectId);
      if (body?.subjectId != null && body?.subjectId !== "" && requestedSubjectId == null) {
        throw new PerformanceSummaryError(400, "invalid_subject", "A valid subject is required.");
      }

      const { data: caller, error: callerError } = await ctx.supabase
        .from("profiles")
        .select("role, active")
        .eq("user_id", callerId)
        .single();
      if (callerError || !caller?.active || !["student", "teacher", "admin"].includes(caller.role)) {
        throw new PerformanceSummaryError(403, "access_denied", "This account cannot request performance summaries.");
      }

      if (body?.attemptPublicId != null) {
        if (!validUuid(body.attemptPublicId) || body?.subjectId != null || body?.studentId != null) {
          throw new PerformanceSummaryError(400, "invalid_attempt_report_request", "Select a valid assessment attempt.");
        }
        return json(await generateMcqPerformanceReport(ctx.supabaseAdmin, callerId, caller.role, body.attemptPublicId));
      }

      let studentId = callerId;
      if (caller.role === "student") {
        if (requestedStudentId != null && requestedStudentId !== callerId) {
          throw new PerformanceSummaryError(403, "student_scope_denied", "Students can request only their own performance summary.");
        }
      } else {
        if (!validUuid(requestedStudentId)) {
          throw new PerformanceSummaryError(400, "student_required", "Select a valid student before requesting a summary.");
        }
        studentId = requestedStudentId as string;
      }

      const { data: target, error: targetError } = await ctx.supabaseAdmin
        .from("profiles")
        .select("role, active")
        .eq("user_id", studentId)
        .maybeSingle();
      if (targetError || !target || target.role !== "student" || !target.active) {
        throw new PerformanceSummaryError(404, "student_not_found", "The active student profile was not found.");
      }

      return json(await generatePerformanceSummary(ctx.supabaseAdmin, studentId, requestedSubjectId));
    } catch (error) {
      if (error instanceof PerformanceSummaryError) return json({ error: error.message, code: error.code }, error.status);
      console.error("Unexpected performance-summary error", error instanceof Error ? error.message : "unknown");
      return json({ error: "The performance summary could not be generated.", code: "unexpected_error" }, 500);
    }
  }),
};
