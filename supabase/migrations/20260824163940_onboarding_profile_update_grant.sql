-- The onboarding function updates both the student's display name and timestamp.
-- Row-level security continues to restrict this to the signed-in student's row.
grant update (display_name, updated_at) on table public.profiles to authenticated;

