const fs = require('fs');
const path = require('path');
const assert = require('assert');

const migrationDirectory = path.resolve(__dirname, '..', 'supabase', 'migrations');
const expected = [
  '20260819174131_initial_v2_schema.sql',
  '20260819174406_harden_security_definer_functions.sql',
  '20260819175302_consolidate_rls_policies.sql',
  '20260824162758_student_onboarding_and_profiles.sql',
  '20260824163940_onboarding_profile_update_grant.sql',
  '20260824171604_question_bank_catalog_management.sql',
  '20260826112259_v5_enrolment_and_profile_persistence.sql',
  '20260826162445_v5_live_assessment_engine.sql',
  '20260826162723_v5_live_assessment_index_hardening.sql',
  '20260827113819_v5_teacher_marking.sql',
  '20260827172000_v5_answer_uploads_ai_marking.sql',
  '20260827181000_v5_teacher_marking_lint_cleanup.sql',
  '20260828163557_production_hardening_file_cleanup.sql',
  '20260828163738_harden_postgres_public_default_privileges.sql',
  '20260829083214_normalize_ai_attempt_question_numbers.sql',
  '20260829084950_handwritten_answer_transcription.sql',
  '20260829163237_release_solutions_after_submission.sql',
  '20260829170505_weekly_ai_insight_refresh.sql',
  '20260829170807_ai_summary_refresh_service_rpc_privileges.sql',
  '20260829172738_ai_marking_final_reassessment_workflow.sql',
  '20260829173226_allow_student_reassessment_request_transition.sql',
  '20260830083328_auto_submit_expired_attempts.sql',
  '20260830083542_fix_expired_attempt_mcq_marking.sql',
  '20260901180418_add_concepts_and_question_metadata.sql',
  '20260901180458_question_bank_concept_active_fields.sql',
  '20260903133645_pilot_v1_security_and_learning_foundation.sql',
  '20260903134557_pilot_v1_units_concepts_auto_assignment.sql',
  '20260903141623_subject_modules_hierarchy.sql',
  '20260910171111_student_permanent_deletion_anonymisation.sql',
  '20260912101636_dynamic_subject_assessment_eligibility.sql',
  '20261010143000_restrict_ai_server_rpc_execution.sql',
  '20261103135800_prc_mcq_ai_attempt_reports.sql',
  '20261218121000_expand_attempt_upload_allowance.sql',
  '20261220120000_disable_legacy_study_practice_interfaces.sql'
];

const actual = fs.readdirSync(migrationDirectory).filter(name => name.endsWith('.sql')).sort();
assert.deepStrictEqual(actual, expected, 'Repository migration ledger must contain every checked-in migration in chronological order.');
for (const fileName of actual) {
  const sql = fs.readFileSync(path.join(migrationDirectory, fileName), 'utf8').trim();
  assert.ok(sql.length > 0, `${fileName} must not be empty.`);
}
console.log('Migration ledger checks passed.');
