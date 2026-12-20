import { withSupabase } from "npm:@supabase/server@1.4.1";

type StudentAccountInput = {
  crn?: unknown;
  name?: unknown;
  phone?: unknown;
  contactEmail?: unknown;
  active?: unknown;
};

function json(body: Record<string, unknown>, status = 200) {
  return Response.json(body, { status });
}

function textValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function createTemporaryPassword() {
  // Human-readable one-time password: avoids ambiguous characters (0/O, 1/I/L)
  // while retaining 40 bits of random entropy across eight base-32 characters.
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const random = crypto.getRandomValues(new Uint32Array(8));
  const code = Array.from(random, (value) => alphabet[value % alphabet.length]).join("");
  return `Mam-${code.slice(0, 4)}-${code.slice(4)}`;
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, ctx) => {
    if (request.method !== "POST") {
      return json({ error: "Method not allowed." }, 405);
    }

    const callerId = ctx.userClaims?.id;
    if (!callerId) {
      return json({ error: "Authentication is required." }, 401);
    }

    const { data: caller, error: callerError } = await ctx.supabase
      .from("profiles")
      .select("role, active")
      .eq("user_id", callerId)
      .single();

    if (callerError || !caller || !caller.active || !["teacher", "admin"].includes(caller.role)) {
      return json({ error: "Only an active teacher can create student accounts." }, 403);
    }

    let input: StudentAccountInput;
    try {
      input = await request.json();
    } catch {
      return json({ error: "A valid student record is required." }, 400);
    }

    const crn = textValue(input.crn).toLowerCase();
    const name = textValue(input.name);
    const phone = textValue(input.phone);
    const contactEmail = textValue(input.contactEmail).toLowerCase();
    const active = input.active !== false;

    if (!/^[a-z0-9_-]{3,32}$/.test(crn)) {
      return json({ error: "Candidate ID must contain 3–32 letters, numbers, underscores or hyphens." }, 400);
    }
    if (name.length < 2 || name.length > 120) {
      return json({ error: "Enter a valid student name." }, 400);
    }
    if (phone.length > 40) {
      return json({ error: "The phone number is too long." }, 400);
    }
    if (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      return json({ error: "Enter a valid contact email." }, 400);
    }

    const { data: duplicate } = await ctx.supabaseAdmin
      .from("profiles")
      .select("user_id")
      .or(`username.eq.${crn},student_number.eq.${crn}`)
      .maybeSingle();

    if (duplicate) {
      return json({ error: "A student account already exists for this Candidate ID." }, 409);
    }

    const loginEmail = `${crn}@candidate.invalid`;
    const temporaryPassword = createTemporaryPassword();
    const { data: created, error: createError } = await ctx.supabaseAdmin.auth.admin.createUser({
      email: loginEmail,
      password: temporaryPassword,
      email_confirm: true,
      app_metadata: { role: "student", student_number: crn },
      user_metadata: {
        username: crn,
        display_name: name,
        phone,
        contact_email: contactEmail,
        must_change_password: true,
      },
    });

    if (createError || !created.user) {
      const message = createError?.message?.toLowerCase().includes("already")
        ? "A student account already exists for this Candidate ID."
        : "The student account could not be created.";
      return json({ error: message }, createError?.message?.toLowerCase().includes("already") ? 409 : 500);
    }

    const userId = created.user.id;
    const { error: profileError } = await ctx.supabaseAdmin.from("profiles").upsert({
      user_id: userId,
      username: crn,
      display_name: name,
      role: "student",
      student_number: crn,
      active,
    }, { onConflict: "user_id" });

    if (profileError) {
      console.error("Student profile upsert failed", {
        code: profileError.code,
        message: profileError.message,
        details: profileError.details,
        hint: profileError.hint,
      });
      await ctx.supabaseAdmin.auth.admin.deleteUser(userId);
      return json({ error: "The account was not saved. No login was created." }, 500);
    }

    const { error: detailsError } = await ctx.supabaseAdmin.from("student_profile_details").upsert({
      user_id: userId,
      phone: phone || null,
      contact_email: contactEmail || null,
      profile_completed_at: null,
    }, { onConflict: "user_id" });

    if (detailsError) {
      console.error("Student profile details upsert failed", {
        code: detailsError.code,
        message: detailsError.message,
        details: detailsError.details,
        hint: detailsError.hint,
      });
      await ctx.supabaseAdmin.auth.admin.deleteUser(userId);
      return json({ error: "The account was not saved. No login was created." }, 500);
    }

    return json({
      student: {
        userId,
        crn,
        name,
        phone,
        contactEmail,
        status: active ? "Active" : "Inactive",
        loginEmail,
      },
      temporaryPassword,
    }, 201);
  }),
};
