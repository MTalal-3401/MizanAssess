import { withSupabase } from "npm:@supabase/server@1.4.1";

type ActionInput = {
  action?: string;
  studentId?: string;
  requestId?: number;
  confirmationCrn?: string;
  note?: string;
};

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status });
}

function randomToken(length = 24) {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const values = crypto.getRandomValues(new Uint32Array(length));
  return Array.from(values, value => alphabet[value % alphabet.length]).join("");
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, ctx) => {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const callerId = ctx.userClaims?.id;
    if (!callerId) return json({ error: "Authentication is required." }, 401);

    const { data: caller, error: callerError } = await ctx.supabaseAdmin
      .from("profiles")
      .select("user_id, role, active, is_anonymized")
      .eq("user_id", callerId)
      .maybeSingle();
    if (callerError || !caller || !caller.active || caller.is_anonymized) {
      return json({ error: "This account cannot perform this action." }, 403);
    }

    let input: ActionInput;
    try { input = await request.json(); }
    catch { return json({ error: "A valid request is required." }, 400); }
    const action = String(input.action || "");

    if (caller.role === "student") {
      if (action === "status") {
        const { data, error } = await ctx.supabaseAdmin
          .from("student_deletion_requests")
          .select("id,status,requested_at,decided_at,decision_note")
          .eq("student_id", callerId)
          .order("requested_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (error) return json({ error: "Deletion request status could not be loaded." }, 500);
        return json({ request: data || null });
      }

      if (action === "request") {
        const { data: existing } = await ctx.supabaseAdmin
          .from("student_deletion_requests")
          .select("id,status,requested_at")
          .eq("student_id", callerId)
          .eq("status", "pending")
          .maybeSingle();
        if (existing) return json({ request: existing });

        const { data, error } = await ctx.supabaseAdmin
          .from("student_deletion_requests")
          .insert({ student_id: callerId, status: "pending" })
          .select("id,status,requested_at")
          .single();
        if (error) return json({ error: "The deletion request could not be submitted." }, 500);
        return json({ request: data }, 201);
      }

      if (action === "cancel") {
        const { error } = await ctx.supabaseAdmin
          .from("student_deletion_requests")
          .delete()
          .eq("student_id", callerId)
          .eq("status", "pending");
        if (error) return json({ error: "The deletion request could not be cancelled." }, 500);
        return json({ cancelled: true });
      }

      return json({ error: "Students can only request, cancel, or view their own deletion request." }, 403);
    }

    if (!["teacher", "admin"].includes(caller.role)) return json({ error: "Teacher access is required." }, 403);

    if (action === "list") {
      const { data: rows, error } = await ctx.supabaseAdmin
        .from("student_deletion_requests")
        .select("id,student_id,status,requested_at,decided_at,decision_note")
        .order("requested_at", { ascending: false });
      if (error) return json({ error: "Deletion requests could not be loaded." }, 500);
      const ids = [...new Set((rows || []).map(row => row.student_id))];
      const { data: profiles } = ids.length ? await ctx.supabaseAdmin
        .from("profiles")
        .select("user_id,display_name,student_number,username")
        .in("user_id", ids) : { data: [] };
      const byId = new Map((profiles || []).map(profile => [profile.user_id, profile]));
      return json({ requests: (rows || []).map(row => {
        const profile = byId.get(row.student_id);
        return {
          id: row.id,
          studentId: row.student_id,
          status: row.status,
          requestedAt: row.requested_at,
          decidedAt: row.decided_at,
          decisionNote: row.decision_note,
          studentName: profile?.display_name || "Student",
          crn: profile?.student_number || profile?.username || ""
        };
      }) });
    }

    if (action === "decline") {
      const requestId = Number(input.requestId || 0);
      if (!requestId) return json({ error: "A deletion request is required." }, 400);
      const { error } = await ctx.supabaseAdmin
        .from("student_deletion_requests")
        .update({ status: "rejected", decided_at: new Date().toISOString(), decided_by: callerId, decision_note: String(input.note || "") || null })
        .eq("id", requestId)
        .eq("status", "pending");
      if (error) return json({ error: "The request could not be declined." }, 500);
      return json({ declined: true });
    }

    if (action !== "delete") return json({ error: "Unknown action." }, 400);

    const studentId = String(input.studentId || "");
    if (!studentId) return json({ error: "A student is required." }, 400);
    const { data: target, error: targetError } = await ctx.supabaseAdmin
      .from("profiles")
      .select("user_id,role,active,is_anonymized,username,student_number")
      .eq("user_id", studentId)
      .maybeSingle();
    if (targetError || !target || target.role !== "student" || target.is_anonymized) {
      return json({ error: "The student profile was not found." }, 404);
    }
    const crn = target.student_number || target.username;
    if (String(input.confirmationCrn || "").trim() !== String(crn || "")) {
      return json({ error: "The Candidate ID confirmation does not match." }, 400);
    }

    // Files can contain handwritten names/Candidate IDs. They are removed before identity transfer.
    const { data: attemptRows, error: attemptsError } = await ctx.supabaseAdmin
      .from("attempts").select("id").eq("student_id", studentId);
    if (attemptsError) return json({ error: "The student's academic records could not be prepared." }, 500);
    const attemptIds = (attemptRows || []).map(row => row.id);
    if (attemptIds.length) {
      const { data: files, error: filesError } = await ctx.supabaseAdmin
        .from("attempt_files").select("storage_path").in("attempt_id", attemptIds);
      if (filesError) return json({ error: "Uploaded answer files could not be inspected." }, 500);
      const paths = (files || []).map(row => row.storage_path).filter(Boolean);
      if (paths.length) {
        const { error: storageError } = await ctx.supabaseAdmin.storage.from("attempt-files").remove(paths);
        if (storageError) return json({ error: "Uploaded answer files could not be securely removed. No profile data was deleted." }, 500);
      }
    }

    const shadowKey = crypto.randomUUID();
    const shadowUsername = `anon_${randomToken(28)}`;
    const shadowEmail = `deleted.${shadowKey}.${randomToken(12)}@candidate.invalid`;
    const shadowPassword = `${randomToken(24)}!${randomToken(12)}`;
    const { data: shadowAuth, error: shadowAuthError } = await ctx.supabaseAdmin.auth.admin.createUser({
      email: shadowEmail,
      password: shadowPassword,
      email_confirm: true,
      app_metadata: { role: "student", anonymized: true },
      user_metadata: { username: shadowUsername, display_name: "Anonymous learner" }
    });
    if (shadowAuthError || !shadowAuth.user) return json({ error: "An anonymous academic identity could not be created." }, 500);
    const shadowId = shadowAuth.user.id;

    try {
      const { error: shadowProfileError } = await ctx.supabaseAdmin.from("profiles").upsert({
        user_id: shadowId,
        username: shadowUsername,
        display_name: "Anonymous learner",
        role: "student",
        student_number: null,
        active: false,
        is_anonymized: true,
        anonymized_at: new Date().toISOString()
      }, { onConflict: "user_id" });
      if (shadowProfileError) throw shadowProfileError;
      await ctx.supabaseAdmin.from("student_profile_details").delete().eq("user_id", shadowId);

      const { data: result, error: anonymizeError } = await ctx.supabaseAdmin.rpc("anonymize_student_records", {
        p_student_id: studentId,
        p_shadow_id: shadowId,
        p_actor_id: callerId
      });
      if (anonymizeError) throw anonymizeError;

      const { error: deleteAuthError } = await ctx.supabaseAdmin.auth.admin.deleteUser(studentId);
      if (deleteAuthError) {
        // Fail closed: make any orphaned Auth identity unusable and non-identifying.
        await ctx.supabaseAdmin.auth.admin.updateUserById(studentId, {
          email: `retired.${crypto.randomUUID()}@candidate.invalid`,
          password: `${randomToken(30)}!${randomToken(10)}`,
          user_metadata: {},
          app_metadata: { retired: true },
          ban_duration: "876000h"
        });
      }
      return json({ deleted: true, anonymized: true, result });
    } catch {
      await ctx.supabaseAdmin.auth.admin.deleteUser(shadowId);
      return json({ error: "The deletion process could not be completed. The identifiable academic profile was not transferred." }, 500);
    }
  })
};
