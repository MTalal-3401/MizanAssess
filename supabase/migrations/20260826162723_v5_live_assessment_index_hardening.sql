create index question_versions_created_by_idx
  on public.question_versions (created_by);

create index question_version_solutions_examiner_profile_id_idx
  on public.question_version_solutions (examiner_profile_id);
