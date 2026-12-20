const fs = require('fs');
const assert = require('assert');

const sql = fs.readFileSync('supabase/migrations/20260912101636_dynamic_subject_assessment_eligibility.sql', 'utf8');

assert(sql.includes('sync_assessment_assignments_for_enrolment'), 'active enrolments must synchronize existing assessment assignments');
assert(sql.includes('after insert or update of active, subject_id on public.subject_enrolments'), 'subject enrolment changes must trigger assignment synchronization');
assert(sql.includes('join public.subject_enrolments se'), 'assessment access must be derived from live subject enrolment');
assert(sql.includes('se.subject_id = v_assessment.subject_id'), 'attempt start must verify enrolment in the assessment subject');
assert(sql.includes('insert into public.assessment_assignments (assessment_id, student_id)'), 'legacy assignment projection must be backfilled for compatibility');
assert(!sql.includes("raise exception 'This assessment is not assigned to your account'"), 'attempt eligibility must not depend on the old frozen assignment snapshot');
assert(sql.includes("v_assessment.status <> 'published'"), 'only published assessments may be attempted');
assert(sql.includes('v_assessment.deadline_at <= v_now'), 'closed assessments must remain unavailable');

console.log('Dynamic subject assessment eligibility contract passed.');
