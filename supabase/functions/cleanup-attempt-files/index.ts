import { createClient } from "npm:@supabase/supabase-js@2.57.4";

type CleanupFile = {
  id: number;
  attempt_id: number;
  question_version_id: number | null;
  storage_path: string;
};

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
  for (let index = 0; index < left.length; index += 1) {
    mismatch |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return mismatch === 0;
}

export default {
  async fetch(request: Request) {
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      console.error("Cleanup worker is missing built-in Supabase server configuration.");
      return json({ error: "Cleanup service is unavailable." }, 503);
    }

    const suppliedToken = request.headers.get("x-mam-cleanup-token")?.trim() ?? "";
    if (!suppliedToken || suppliedToken.length > 256) return json({ error: "Unauthorized." }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: secretRow, error: secretError } = await admin
      .from("system_service_secrets")
      .select("secret_hash")
      .eq("name", "attempt_file_cleanup")
      .eq("active", true)
      .maybeSingle();

    if (secretError || !secretRow?.secret_hash) {
      console.error("Cleanup authorization configuration is unavailable.", { code: secretError?.code ?? null });
      return json({ error: "Cleanup service is unavailable." }, 503);
    }

    const suppliedHash = await sha256(suppliedToken);
    if (!constantTimeEqual(suppliedHash, String(secretRow.secret_hash))) {
      return json({ error: "Unauthorized." }, 401);
    }

    const { data: claimedData, error: claimError } = await admin.rpc("claim_expired_attempt_files", {
      p_limit: 100,
    });
    if (claimError) {
      console.error("Expired-file claim failed.", { code: claimError.code });
      return json({ error: "Cleanup could not claim expired files." }, 500);
    }

    const files = (Array.isArray(claimedData) ? claimedData : []) as CleanupFile[];
    if (!files.length) return json({ deleted: 0, failed: 0 });

    const storagePaths = files.map((file) => file.storage_path);
    const { error: removalError } = await admin.storage.from("attempt-files").remove(storagePaths);
    const deleted = !removalError;

    if (removalError) {
      console.error("Expired answer-page removal failed.", {
        code: (removalError as { statusCode?: string }).statusCode ?? null,
        fileCount: files.length,
      });
    }

    const { error: finalizeError } = await admin.rpc("finalize_expired_attempt_file_cleanup", {
      p_file_ids: files.map((file) => Number(file.id)),
      p_deleted: deleted,
    });
    if (finalizeError) {
      console.error("Expired-file cleanup metadata finalization failed.", { code: finalizeError.code });
      return json({ error: "Cleanup completed partially; metadata confirmation failed." }, 500);
    }

    return json({
      deleted: deleted ? files.length : 0,
      failed: deleted ? 0 : files.length,
    });
  },
};
