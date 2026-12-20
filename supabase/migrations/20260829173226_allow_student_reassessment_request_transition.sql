create or replace function private.prepare_attempt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assessment_marks numeric(8,2);
  privileged boolean;
  reassessment_request boolean;
begin
  privileged := coalesce((select auth.jwt() ->> 'role') = 'service_role', false)
    or (select private.is_staff());

  if tg_op = 'INSERT' then
    select a.total_marks into assessment_marks
    from public.assessments a
    where a.id = new.assessment_id;
    new.max_marks := assessment_marks;
    new.status := 'in_progress';
    new.awarded_marks := null;
    new.final_mark_source := null;
    new.submitted_at := null;
    new.marked_at := null;
    new.marked_by := null;
    new.examiner_comment := null;
    new.updated_at := now();
  elsif not privileged then
    reassessment_request := (
      old.status = 'marked'
      and old.final_mark_source = 'ai'
      and old.reassessment_status is null
      and new.status = 'marked'
      and new.final_mark_source = 'ai'
      and new.awarded_marks is not distinct from old.awarded_marks
      and new.submitted_at is not distinct from old.submitted_at
      and new.marked_at is not distinct from old.marked_at
      and new.marked_by is not distinct from old.marked_by
      and new.examiner_comment is not distinct from old.examiner_comment
      and new.ai_marked_at is not distinct from old.ai_marked_at
      and new.ai_report is not distinct from old.ai_report
      and new.reassessment_status = 'pending'
      and new.reassessment_requested_at is not null
      and new.reassessment_completed_at is null
      and new.reassessment_completed_by is null
    );

    new.assessment_id := old.assessment_id;
    new.student_id := old.student_id;
    new.started_at := old.started_at;
    new.due_at := old.due_at;
    new.max_marks := old.max_marks;

    if reassessment_request then
      new.status := old.status;
      new.awarded_marks := old.awarded_marks;
      new.final_mark_source := old.final_mark_source;
      new.submitted_at := old.submitted_at;
      new.marked_at := old.marked_at;
      new.marked_by := old.marked_by;
      new.examiner_comment := old.examiner_comment;
      new.ai_marked_at := old.ai_marked_at;
      new.ai_report := old.ai_report;
      new.reassessment_status := 'pending';
      new.reassessment_completed_at := null;
      new.reassessment_completed_by := null;
    else
      if new.status not in ('in_progress', 'submitted', 'marked') then
        raise exception 'Students cannot set a marking status';
      end if;
      if new.status = 'in_progress' then
        new.awarded_marks := null;
        new.final_mark_source := null;
        new.submitted_at := old.submitted_at;
        new.marked_at := null;
        new.marked_by := null;
        new.examiner_comment := null;
      elsif new.status = 'submitted' then
        new.awarded_marks := null;
        new.final_mark_source := null;
        new.submitted_at := coalesce(old.submitted_at, now());
        new.marked_at := null;
        new.marked_by := null;
        new.examiner_comment := null;
      elsif new.status = 'marked' then
        if new.awarded_marks is null or new.final_mark_source is distinct from 'rules' then
          raise exception 'A rules-marked attempt requires a valid mark';
        end if;
        new.submitted_at := coalesce(old.submitted_at, now());
        new.marked_at := coalesce(old.marked_at, now());
        new.marked_by := null;
        new.examiner_comment := 'Multiple-choice answers were marked automatically.';
      end if;
    end if;
    new.updated_at := now();
  else
    new.updated_at := now();
  end if;
  return new;
end;
$$;
