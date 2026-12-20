-- MizanAssess — read-only compatibility check
--
-- The authoritative database history is stored in supabase/migrations/.
-- This script performs no DDL; it only verifies expected profile columns.

select
  column_name,
  data_type,
  is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'profiles'
  and column_name in (
    'user_id',
    'username',
    'display_name',
    'role',
    'student_number',
    'active'
  )
order by ordinal_position;
