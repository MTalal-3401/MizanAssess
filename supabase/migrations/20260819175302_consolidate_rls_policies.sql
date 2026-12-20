drop policy "staff manage enrolments" on public.subject_enrolments;
create policy "staff create enrolments" on public.subject_enrolments for insert to authenticated with check ((select private.is_staff()));
create policy "staff update enrolments" on public.subject_enrolments for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete enrolments" on public.subject_enrolments for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage groups" on public.student_groups;
create policy "staff create groups" on public.student_groups for insert to authenticated with check ((select private.is_staff()));
create policy "staff update groups" on public.student_groups for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete groups" on public.student_groups for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage group members" on public.group_members;
create policy "staff create group members" on public.group_members for insert to authenticated with check ((select private.is_staff()));
create policy "staff update group members" on public.group_members for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete group members" on public.group_members for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage questions" on public.questions;
create policy "staff create questions" on public.questions for insert to authenticated with check ((select private.is_staff()));
create policy "staff update questions" on public.questions for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete questions" on public.questions for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage options" on public.question_options;
create policy "staff create options" on public.question_options for insert to authenticated with check ((select private.is_staff()));
create policy "staff update options" on public.question_options for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete options" on public.question_options for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage requirements" on public.question_requirements;
create policy "staff create requirements" on public.question_requirements for insert to authenticated with check ((select private.is_staff()));
create policy "staff update requirements" on public.question_requirements for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete requirements" on public.question_requirements for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage solutions" on public.question_solutions;
create policy "staff create solutions" on public.question_solutions for insert to authenticated with check ((select private.is_staff()));
create policy "staff update solutions" on public.question_solutions for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete solutions" on public.question_solutions for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage assessments" on public.assessments;
create policy "staff create assessments" on public.assessments for insert to authenticated with check ((select private.is_staff()));
create policy "staff update assessments" on public.assessments for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete assessments" on public.assessments for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage assessment questions" on public.assessment_questions;
create policy "staff create assessment questions" on public.assessment_questions for insert to authenticated with check ((select private.is_staff()));
create policy "staff update assessment questions" on public.assessment_questions for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete assessment questions" on public.assessment_questions for delete to authenticated using ((select private.is_staff()));

drop policy "staff manage assignments" on public.assessment_assignments;
create policy "staff create assignments" on public.assessment_assignments for insert to authenticated with check ((select private.is_staff()));
create policy "staff update assignments" on public.assessment_assignments for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));
create policy "staff delete assignments" on public.assessment_assignments for delete to authenticated using ((select private.is_staff()));

drop policy "students create assigned attempts" on public.attempts;
drop policy "students update own in-progress attempts" on public.attempts;
drop policy "staff manage attempts" on public.attempts;
create policy "create assigned or staff attempts" on public.attempts for insert to authenticated
with check ((select private.is_staff()) or (student_id = (select auth.uid()) and private.can_access_assessment(assessment_id)));
create policy "update own or staff attempts" on public.attempts for update to authenticated
using ((select private.is_staff()) or (student_id = (select auth.uid()) and status = 'in_progress'))
with check ((select private.is_staff()) or student_id = (select auth.uid()));

drop policy "students create unlocked answers" on public.attempt_answers;
drop policy "students update unlocked answers" on public.attempt_answers;
drop policy "staff manage answers" on public.attempt_answers;
create policy "create unlocked or staff answers" on public.attempt_answers for insert to authenticated
with check ((select private.is_staff()) or private.can_write_attempt(attempt_id));
create policy "update unlocked or staff answers" on public.attempt_answers for update to authenticated
using ((select private.is_staff()) or (private.can_write_attempt(attempt_id) and locked_at is null))
with check ((select private.is_staff()) or private.can_write_attempt(attempt_id));

drop policy "students add files to unlocked attempts" on public.attempt_files;
drop policy "staff manage files" on public.attempt_files;
create policy "create unlocked or staff files" on public.attempt_files for insert to authenticated
with check ((select private.is_staff()) or private.can_write_attempt(attempt_id));
create policy "staff update files" on public.attempt_files for update to authenticated
using ((select private.is_staff())) with check ((select private.is_staff()));

drop policy "staff manage markings" on public.ai_markings;
create policy "staff create markings" on public.ai_markings for insert to authenticated with check ((select private.is_staff()));
create policy "staff update markings" on public.ai_markings for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

drop policy "staff manage reviews" on public.teacher_reviews;
create policy "staff create reviews" on public.teacher_reviews for insert to authenticated with check ((select private.is_staff()));
create policy "staff update reviews" on public.teacher_reviews for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

drop policy "staff manage snapshots" on public.performance_snapshots;
create policy "staff create snapshots" on public.performance_snapshots for insert to authenticated with check ((select private.is_staff()));
create policy "staff update snapshots" on public.performance_snapshots for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

drop policy "staff manage summaries" on public.ai_summaries;
create policy "staff create summaries" on public.ai_summaries for insert to authenticated with check ((select private.is_staff()));
create policy "staff update summaries" on public.ai_summaries for update to authenticated using ((select private.is_staff())) with check ((select private.is_staff()));

