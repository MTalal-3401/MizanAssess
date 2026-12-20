-- V5 written-answer uploads, AI examination reports and released solutions.
-- Keeps uploaded pages private, binds them to immutable question versions, and
-- exposes privileged AI transitions only to the service_role Edge Function.

alter table public.attempts
  add column ai_marked_at timestamptz,
  add column ai_report jsonb;

alter table public.attempts
  add constraint attempts_ai_report_object_check
    check (ai_report is null or jsonb_typeof(ai_report) = 'object');

alter table public.attempt_files
  add column question_version_id bigint,
  add column uploaded_by uuid,
  add column original_name text,
  add column processing_status text not null default 'pending',
  add column processed_at timestamptz,
  add column delete_after timestamptz not null default (now() + interval '7 days'),
  add column deleted_at timestamptz;

update public.attempt_files af
set uploaded_by = at.student_id,
    original_name = coalesce(nullif(regexp_replace(af.storage_path, '^.*/', ''), ''), 'uploaded-answer')
from public.attempts at
where at.id = af.attempt_id;

alter table public.attempt_files
  alter column uploaded_by set not null,
  alter column original_name set not null;

alter table public.attempt_files
  add constraint attempt_files_question_version_id_fkey
    foreign key (question_version_id) references public.question_versions(id),
  add constraint attempt_files_uploaded_by_fkey
    foreign key (uploaded_by) references public.profiles(user_id),
  add constraint attempt_files_original_name_length_check
    check (char_length(original_name) between 1 and 255),
  add constraint attempt_files_content_type_check
    check (content_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  add constraint attempt_files_processing_status_check
    check (processing_status in ('pending', 'processed', 'delete_failed', 'deleted'));

create index attempt_files_question_version_id_idx
  on public.attempt_files (question_version_id)
  where question_version_id is not null;
create index attempt_files_active_attempt_question_idx
  on public.attempt_files (attempt_id, question_version_id, created_at)
  where deleted_at is null;
create index attempt_files_cleanup_idx
  on public.attempt_files (delete_after)
  where deleted_at is null;
create index attempts_ai_marked_at_idx
  on public.attempts (ai_marked_at)
  where ai_marked_at is not null;

drop index public.attempts_pending_marking_idx;
create index attempts_pending_marking_idx
  on public.attempts (assessment_id, submitted_at)
  where status in ('submitted', 'review');

update storage.buckets
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
where id = 'attempt-files';

create or replace function private.can_upload_attempt_object(target_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with parsed as (
    select storage.foldername(target_name) as folders
  )
  select exists (
    select 1
    from parsed p
    join public.attempts at
      on at.student_id = (select auth.uid())
     and at.public_id::text = p.folders[2]
    join public.assessment_questions aq
      on aq.assessment_id = at.assessment_id
     and aq.question_version_id = case
       when p.folders[3] ~ '^[0-9]+$' then p.folders[3]::bigint
       else null
     end
    join public.question_versions qv on qv.id = aq.question_version_id
    where cardinality(p.folders) = 3
      and p.folders[1] = (select auth.uid())::text
      and at.status = 'in_progress'
      and now() <= at.due_at
      and qv.question_type in ('short', 'case_study')
      and private.student_is_assessment_ready(at.student_id)
  );
$$;

revoke all on function private.can_upload_attempt_object(text) from public, anon;
grant execute on function private.can_upload_attempt_object(text) to authenticated;

drop policy if exists "students upload own attempt files" on storage.objects;
drop policy if exists "staff delete attempt files" on storage.objects;

create policy "students upload validated attempt pages"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'attempt-files'
  and (select private.can_upload_attempt_object(name))
);

create policy "students delete editable attempt pages"
on storage.objects for delete to authenticated
using (
  bucket_id = 'attempt-files'
  and (
    (select private.is_staff())
    or (select private.can_upload_attempt_object(name))
  )
);

revoke insert, update, delete on table public.attempt_files from authenticated;
grant select on table public.attempt_files to authenticated;

create or replace function public.register_attempt_file(
  p_attempt_public_id uuid,
  p_question_version_id bigint,
  p_storage_path text,
  p_original_name text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_object_metadata jsonb;
  v_content_type text;
  v_size_bytes bigint;
  v_file public.attempt_files%rowtype;
  v_question_file_count integer;
  v_attempt_file_bytes bigint;
begin
  if v_student is null then
    raise exception 'Authentication is required';
  end if;
  if p_original_name is null or char_length(btrim(p_original_name)) not between 1 and 255 then
    raise exception 'The uploaded file name is invalid';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id
    and at.student_id = v_student
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'in_progress' or now() > v_attempt.due_at then
    raise exception 'Files can only be added before this attempt is submitted';
  end if;
  if p_storage_path not like (
    v_student::text || '/' || v_attempt.public_id::text || '/' || p_question_version_id::text || '/%'
  ) then
    raise exception 'The uploaded file path is invalid';
  end if;
  if not exists (
    select 1
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id
      and aq.question_version_id = p_question_version_id
      and qv.question_type in ('short', 'case_study')
  ) then
    raise exception 'Files can only be attached to a written question in this assessment';
  end if;

  select so.metadata into v_object_metadata
  from storage.objects so
  where so.bucket_id = 'attempt-files' and so.name = p_storage_path;
  if not found then
    raise exception 'The uploaded file was not found in private storage';
  end if;

  v_content_type := lower(coalesce(v_object_metadata ->> 'mimetype', ''));
  v_size_bytes := coalesce((v_object_metadata ->> 'size')::bigint, 0);
  if v_content_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Only PDF, JPEG, PNG and WebP answer pages are supported';
  end if;
  if v_size_bytes <= 0 or v_size_bytes > 10485760 then
    raise exception 'Each uploaded answer file must be 10 MB or smaller';
  end if;

  select count(*), coalesce(sum(size_bytes), 0)
  into v_question_file_count, v_attempt_file_bytes
  from public.attempt_files af
  where af.attempt_id = v_attempt.id
    and af.deleted_at is null
    and (af.question_version_id = p_question_version_id or af.question_version_id is null);

  select coalesce(sum(size_bytes), 0)
  into v_attempt_file_bytes
  from public.attempt_files af
  where af.attempt_id = v_attempt.id and af.deleted_at is null;

  if v_question_file_count >= 3 then
    raise exception 'A maximum of three files can be attached to each written question';
  end if;
  if v_attempt_file_bytes + v_size_bytes > 20971520 then
    raise exception 'Uploaded pages for one attempt cannot exceed 20 MB in total';
  end if;

  insert into public.attempt_files (
    attempt_id, question_version_id, uploaded_by, storage_path,
    original_name, content_type, size_bytes, processing_status, delete_after
  ) values (
    v_attempt.id, p_question_version_id, v_student, p_storage_path,
    btrim(p_original_name), v_content_type, v_size_bytes, 'pending', now() + interval '7 days'
  ) returning * into v_file;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_student,
    'attempt_file_uploaded',
    'attempt_file',
    v_file.id::text,
    jsonb_build_object(
      'attemptPublicId', v_attempt.public_id,
      'questionVersionId', p_question_version_id,
      'contentType', v_content_type,
      'sizeBytes', v_size_bytes
    )
  );

  return jsonb_build_object(
    'id', v_file.id,
    'questionVersionId', v_file.question_version_id,
    'originalName', v_file.original_name,
    'contentType', v_file.content_type,
    'sizeBytes', v_file.size_bytes,
    'processingStatus', v_file.processing_status,
    'createdAt', v_file.created_at,
    'deletedAt', v_file.deleted_at
  );
end;
$$;

create or replace function public.mark_attempt_file_deleted(p_file_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_student uuid := (select auth.uid());
begin
  if v_student is null then
    raise exception 'Authentication is required';
  end if;
  update public.attempt_files af
  set processing_status = 'deleted',
      processed_at = coalesce(af.processed_at, now()),
      deleted_at = now(),
      delete_after = now()
  from public.attempts at
  where af.id = p_file_id
    and at.id = af.attempt_id
    and at.student_id = v_student
    and at.status = 'in_progress'
    and now() <= at.due_at
    and af.deleted_at is null;
  if not found then
    raise exception 'The uploaded file cannot be removed';
  end if;
end;
$$;

revoke all on function public.register_attempt_file(uuid, bigint, text, text)
  from public, anon, authenticated;
grant execute on function public.register_attempt_file(uuid, bigint, text, text)
  to authenticated;
revoke all on function public.mark_attempt_file_deleted(bigint)
  from public, anon, authenticated;
grant execute on function public.mark_attempt_file_deleted(bigint)
  to authenticated;

drop policy if exists "read own or staff markings" on public.ai_markings;
create policy "read released own or staff markings"
on public.ai_markings for select to authenticated
using (
  (select private.is_staff())
  or exists (
    select 1
    from public.attempt_answers aa
    join public.attempts at on at.id = aa.attempt_id
    where aa.id = attempt_answer_id
      and at.student_id = (select auth.uid())
      and at.status = 'marked' and ai_markings.provider <> 'mock'
  )
);

create or replace function private.build_attempt_payload(target_attempt_id bigint)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', at.id,
      'publicId', at.public_id,
      'status', at.status,
      'startedAt', at.started_at,
      'dueAt', at.due_at,
      'submittedAt', at.submitted_at,
      'markedAt', at.marked_at,
      'markedBy', at.marked_by,
      'examinerComment', at.examiner_comment,
      'awardedMarks', at.awarded_marks,
      'maxMarks', at.max_marks,
      'finalMarkSource', at.final_mark_source,
      'aiMarkedAt', at.ai_marked_at,
      'aiReport', case
        when (select private.is_staff()) or (
          at.student_id = (select auth.uid()) and at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock'
        ) then at.ai_report
        else null
      end
    ),
    'assessment', jsonb_build_object(
      'id', a.id,
      'publicId', a.public_id,
      'subjectId', a.subject_id,
      'title', a.title,
      'instructions', a.instructions,
      'releaseAt', a.release_at,
      'deadlineAt', a.deadline_at,
      'solutionReleaseAt', a.solution_release_at,
      'durationMinutes', a.duration_minutes,
      'totalMarks', a.total_marks,
      'status', a.status
    ),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'versionId', qv.id,
          'questionId', qv.question_id,
          'externalId', qv.external_id,
          'chapterId', qv.chapter_id,
          'topic', qv.topic,
          'questionType', qv.question_type,
          'questionText', qv.question_text,
          'scenario', qv.scenario,
          'difficulty', qv.difficulty,
          'marks', coalesce(aq.marks_override, qv.marks),
          'suggestedMinutes', qv.suggested_minutes,
          'position', aq.position,
          'options', coalesce((
            select jsonb_agg(
              jsonb_build_object('key', qvo.option_key, 'text', qvo.option_text)
              order by qvo.option_key
            )
            from public.question_version_options qvo
            where qvo.question_version_id = qv.id
          ), '[]'::jsonb),
          'requirements', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'label', qvr.label,
                'text', qvr.requirement_text,
                'marks', qvr.marks,
                'position', qvr.position
              )
              order by qvr.position
            )
            from public.question_version_requirements qvr
            where qvr.question_version_id = qv.id
          ), '[]'::jsonb),
          'solution', case
            when (select private.is_staff()) or (
              at.student_id = (select auth.uid())
              and at.status = 'marked'
              and a.solution_release_at is not null
              and a.solution_release_at <= now()
            ) then (
              select jsonb_build_object(
                'correctOption', qvs.correct_option,
                'suggestedAnswer', qvs.suggested_answer,
                'markingScheme', qvs.marking_scheme
              )
              from public.question_version_solutions qvs
              where qvs.question_version_id = qv.id
            )
            else null
          end
        )
        order by aq.position
      )
      from public.assessment_questions aq
      join public.question_versions qv on qv.id = aq.question_version_id
      where aq.assessment_id = a.id
    ), '[]'::jsonb),
    'answers', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'questionVersionId', aa.question_version_id,
          'selectedOption', aa.selected_option,
          'textAnswer', aa.text_answer,
          'autoAwardedMarks', case
            when (select private.is_staff()) or at.status = 'marked'
              then aa.auto_awarded_marks
            else null
          end,
          'teacherAwardedMarks', case
            when (select private.is_staff()) or at.status = 'marked'
              then tr.final_marks
            else null
          end,
          'teacherFeedback', case
            when (select private.is_staff()) or at.status = 'marked'
              then tr.feedback
            else null
          end,
          'aiAwardedMarks', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then am.awarded_marks
            else null
          end,
          'aiFeedback', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then am.feedback ->> 'feedback'
            else null
          end,
          'aiStrengths', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then coalesce(am.feedback -> 'strengths', '[]'::jsonb)
            else null
          end,
          'aiImprovements', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then coalesce(am.feedback -> 'improvements', '[]'::jsonb)
            else null
          end,
          'aiReviewRequired', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then coalesce((am.feedback ->> 'reviewRequired')::boolean, false)
            else null
          end,
          'aiConfidence', case
            when (select private.is_staff()) or (at.status = 'marked' and coalesce(at.ai_report->>'provider','') <> 'mock')
              then am.confidence
            else null
          end,
          'lockedAt', aa.locked_at,
          'updatedAt', aa.updated_at
        )
        order by aa.id
      )
      from public.attempt_answers aa
      left join public.teacher_reviews tr on tr.attempt_answer_id = aa.id
      left join lateral (
        select aim.*
        from public.ai_markings aim
        where aim.attempt_answer_id = aa.id
        order by aim.created_at desc, aim.id desc
        limit 1
      ) am on true
      where aa.attempt_id = at.id
    ), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', af.id,
          'questionVersionId', af.question_version_id,
          'originalName', af.original_name,
          'contentType', af.content_type,
          'sizeBytes', af.size_bytes,
          'processingStatus', af.processing_status,
          'createdAt', af.created_at,
          'processedAt', af.processed_at,
          'deletedAt', af.deleted_at
        )
        order by af.created_at, af.id
      )
      from public.attempt_files af
      where af.attempt_id = at.id
    ), '[]'::jsonb)
  )
  from public.attempts at
  join public.assessments a on a.id = at.assessment_id
  where at.id = target_attempt_id;
$$;

create or replace function public.claim_attempt_ai_marking(
  p_attempt_public_id uuid,
  p_student_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
begin
  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id and at.student_id = p_student_id
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;

  if v_attempt.status = 'marking' and v_attempt.updated_at < now() - interval '10 minutes' then
    update public.attempts set status = 'submitted', updated_at = now()
    where id = v_attempt.id;
    v_attempt.status := 'submitted';
  end if;
  if v_attempt.status = 'marking' then
    raise exception 'AI marking is already in progress';
  end if;
  if v_attempt.status <> 'submitted' or v_attempt.ai_marked_at is not null then
    raise exception 'Only an unmarked submitted written attempt can be proposed by AI';
  end if;
  if not exists (
    select 1
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq'
  ) then
    raise exception 'This assessment does not contain written questions';
  end if;

  update public.attempts
  set status = 'marking', updated_at = now()
  where id = v_attempt.id;

  return jsonb_build_object(
    'attemptId', v_attempt.id,
    'attemptPublicId', v_attempt.public_id,
    'studentId', v_attempt.student_id,
    'assessmentId', v_attempt.assessment_id,
    'maxMarks', v_attempt.max_marks,
    'automaticMarks', coalesce((
      select sum(aa.auto_awarded_marks)
      from public.attempt_answers aa
      join public.question_versions qv on qv.id = aa.question_version_id
      where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq'
    ), 0),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'answerId', aa.id,
          'questionVersionId', qv.id,
          'questionType', qv.question_type,
          'questionText', qv.question_text,
          'scenario', qv.scenario,
          'marks', coalesce(aq.marks_override, qv.marks),
          'typedAnswer', coalesce(aa.text_answer, ''),
          'requirements', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'label', qvr.label,
                'text', qvr.requirement_text,
                'marks', qvr.marks,
                'position', qvr.position
              ) order by qvr.position
            )
            from public.question_version_requirements qvr
            where qvr.question_version_id = qv.id
          ), '[]'::jsonb),
          'solution', (
            select jsonb_build_object(
              'suggestedAnswer', qvs.suggested_answer,
              'markingScheme', qvs.marking_scheme
            )
            from public.question_version_solutions qvs
            where qvs.question_version_id = qv.id
          ),
          'files', coalesce((
            select jsonb_agg(
              jsonb_build_object(
                'id', af.id,
                'storagePath', af.storage_path,
                'originalName', af.original_name,
                'contentType', af.content_type,
                'sizeBytes', af.size_bytes
              ) order by af.created_at, af.id
            )
            from public.attempt_files af
            where af.attempt_id = v_attempt.id
              and af.question_version_id = qv.id
              and af.deleted_at is null
          ), '[]'::jsonb)
        ) order by aq.position
      )
      from public.assessment_questions aq
      join public.question_versions qv on qv.id = aq.question_version_id
      join public.attempt_answers aa
        on aa.attempt_id = v_attempt.id
       and aa.question_version_id = qv.id
      where aq.assessment_id = v_attempt.assessment_id
        and qv.question_type <> 'mcq'
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.release_attempt_ai_marking(
  p_attempt_id bigint,
  p_student_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.attempts
  set status = 'submitted', updated_at = now()
  where id = p_attempt_id
    and student_id = p_student_id
    and status = 'marking';

  if found then
    insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
    select p_student_id, 'ai_marking_failed', 'attempt', at.public_id::text,
           jsonb_build_object('reason', left(coalesce(p_reason, 'AI marking failed'), 500))
    from public.attempts at where at.id = p_attempt_id;
  end if;
end;
$$;

create or replace function public.complete_attempt_ai_marking(
  p_attempt_id bigint,
  p_student_id uuid,
  p_results jsonb,
  p_provider text,
  p_model text,
  p_prompt_fingerprint text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_cost_usd numeric,
  p_deleted_file_ids bigint[]
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_answer record;
  v_result jsonb;
  v_result_count integer;
  v_awarded numeric(8,2);
  v_ai_marks numeric(8,2) := 0;
  v_auto_marks numeric(8,2) := 0;
  v_confidence numeric(5,4);
  v_review_required boolean;
  v_any_review boolean := false;
  v_summary text;
  v_final_status text;
begin
  if jsonb_typeof(p_results) <> 'object'
     or jsonb_typeof(p_results -> 'questions') <> 'array' then
    raise exception 'The AI marking report is invalid';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.id = p_attempt_id and at.student_id = p_student_id
  for update;
  if not found or v_attempt.status <> 'marking' then
    raise exception 'The attempt is not reserved for AI marking';
  end if;

  select count(*) into v_result_count
  from jsonb_array_elements(p_results -> 'questions');
  if v_result_count <> (
    select count(*)
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq'
  ) then
    raise exception 'The AI report does not cover every written question';
  end if;

  for v_answer in
    select aa.id as answer_id,
           aa.question_version_id,
           coalesce(aq.marks_override, qv.marks) as maximum_marks
    from public.attempt_answers aa
    join public.assessment_questions aq
      on aq.assessment_id = v_attempt.assessment_id
     and aq.question_version_id = aa.question_version_id
    join public.question_versions qv on qv.id = aa.question_version_id
    where aa.attempt_id = v_attempt.id and qv.question_type <> 'mcq'
    order by aq.position
  loop
    select item into v_result
    from jsonb_array_elements(p_results -> 'questions') as supplied(item)
    where (item ->> 'question_version_id')::bigint = v_answer.question_version_id;
    if not found then
      raise exception 'The AI report is missing a written question';
    end if;

    v_awarded := (v_result ->> 'marks_awarded')::numeric;
    v_confidence := (v_result ->> 'confidence')::numeric;
    v_review_required := coalesce((v_result ->> 'review_required')::boolean, false)
      or v_confidence < 0.7000;
    if v_awarded < 0 or v_awarded > v_answer.maximum_marks then
      raise exception 'An AI mark is outside the question maximum';
    end if;
    if v_confidence < 0 or v_confidence > 1 then
      raise exception 'An AI confidence value is invalid';
    end if;

    insert into public.ai_markings (
      attempt_answer_id, awarded_marks, feedback, confidence,
      provider, model, prompt_fingerprint, input_tokens, output_tokens, cost_usd
    ) values (
      v_answer.answer_id,
      v_awarded,
      jsonb_build_object(
        'feedback', left(coalesce(v_result ->> 'feedback', ''), 10000),
        'strengths', coalesce(v_result -> 'strengths', '[]'::jsonb),
        'improvements', coalesce(v_result -> 'improvements', '[]'::jsonb),
        'reviewRequired', v_review_required,
        'maximumMarks', v_answer.maximum_marks
      ),
      v_confidence,
      left(coalesce(p_provider, 'openai'), 100),
      left(coalesce(p_model, 'unknown'), 100),
      left(coalesce(p_prompt_fingerprint, ''), 255),
      greatest(coalesce(p_input_tokens, 0), 0),
      greatest(coalesce(p_output_tokens, 0), 0),
      greatest(coalesce(p_cost_usd, 0), 0)
    );
    v_ai_marks := v_ai_marks + v_awarded;
    v_any_review := v_any_review or v_review_required;
  end loop;

  select coalesce(sum(aa.auto_awarded_marks), 0)
  into v_auto_marks
  from public.attempt_answers aa
  join public.question_versions qv on qv.id = aa.question_version_id
  where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq';

  v_summary := left(coalesce(p_results ->> 'overall_summary', ''), 10000);
  v_final_status := case when v_any_review then 'review' else 'marked' end;

  update public.attempt_files af
  set processing_status = 'processed',
      processed_at = now()
  where af.attempt_id = v_attempt.id and af.deleted_at is null;

  update public.attempt_files af
  set processing_status = 'deleted',
      processed_at = now(),
      deleted_at = now(),
      delete_after = now()
  where af.attempt_id = v_attempt.id
    and af.id = any(coalesce(p_deleted_file_ids, '{}'::bigint[]));

  update public.attempts
  set status = v_final_status,
      awarded_marks = v_auto_marks + v_ai_marks,
      final_mark_source = 'ai',
      marked_at = case when v_final_status = 'marked' then now() else null end,
      marked_by = null,
      examiner_comment = nullif(v_summary, ''),
      ai_marked_at = now(),
      ai_report = jsonb_build_object(
        'overallSummary', v_summary,
        'strengths', coalesce(p_results -> 'overall_strengths', '[]'::jsonb),
        'improvements', coalesce(p_results -> 'overall_improvements', '[]'::jsonb),
        'reviewRequired', v_any_review,
        'provider', left(coalesce(p_provider, 'openai'), 100),
        'model', left(coalesce(p_model, 'unknown'), 100)
      ),
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    p_student_id,
    'attempt_ai_marked',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'status', v_attempt.status,
      'awardedMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'reviewRequired', v_any_review,
      'provider', p_provider,
      'model', p_model,
      'deletedFileCount', cardinality(coalesce(p_deleted_file_ids, '{}'::bigint[]))
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

create or replace function public.record_attempt_file_cleanup(
  p_attempt_id bigint,
  p_file_ids bigint[],
  p_deleted boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.attempt_files af
  set processing_status = case when p_deleted then 'deleted' else 'delete_failed' end,
      processed_at = coalesce(af.processed_at, now()),
      deleted_at = case when p_deleted then now() else null end,
      delete_after = case when p_deleted then now() else now() + interval '1 day' end
  where af.attempt_id = p_attempt_id
    and af.id = any(coalesce(p_file_ids, '{}'::bigint[]));

  return private.build_attempt_payload(p_attempt_id);
end;
$$;

revoke all on function public.claim_attempt_ai_marking(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.release_attempt_ai_marking(bigint, uuid, text)
  from public, anon, authenticated;
revoke all on function public.complete_attempt_ai_marking(
  bigint, uuid, jsonb, text, text, text, integer, integer, numeric, bigint[]
) from public, anon, authenticated;
revoke all on function public.record_attempt_file_cleanup(bigint, bigint[], boolean)
  from public, anon, authenticated;
grant execute on function public.claim_attempt_ai_marking(uuid, uuid) to service_role;
grant execute on function public.release_attempt_ai_marking(bigint, uuid, text) to service_role;
grant execute on function public.complete_attempt_ai_marking(
  bigint, uuid, jsonb, text, text, text, integer, integer, numeric, bigint[]
) to service_role;
grant execute on function public.record_attempt_file_cleanup(bigint, bigint[], boolean) to service_role;

create or replace function public.finalize_attempt_marking(
  p_attempt_public_id uuid,
  p_question_version_ids bigint[],
  p_marks numeric[],
  p_feedback text[],
  p_examiner_comment text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_teacher uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_written_count integer;
  v_auto_marks numeric(8,2);
  v_teacher_marks numeric(8,2) := 0;
  v_answer_id bigint;
  v_ai_marking_id bigint;
  v_max_marks numeric(8,2);
  v_index integer;
begin
  if v_teacher is null or not (select private.is_staff()) then
    raise exception 'Active teacher access is required';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.public_id = p_attempt_public_id
  for update;
  if not found then
    raise exception 'Attempt not found';
  end if;
  if not exists (
    select 1 from public.assessments a
    where a.id = v_attempt.assessment_id
      and (a.created_by = v_teacher or (select private.is_admin()))
  ) then
    raise exception 'Only the assessment teacher can publish this result';
  end if;
  if v_attempt.status not in ('submitted', 'review') then
    raise exception 'Only a submitted or AI-reviewed written attempt can be marked';
  end if;
  if char_length(coalesce(p_examiner_comment, '')) > 10000 then
    raise exception 'Overall feedback exceeds the 10000 character limit';
  end if;

  select count(*) into v_written_count
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  where aq.assessment_id = v_attempt.assessment_id and qv.question_type <> 'mcq';

  if v_written_count = 0 then
    raise exception 'This assessment does not contain written questions';
  end if;
  if p_question_version_ids is null or p_marks is null or p_feedback is null
     or cardinality(p_question_version_ids) <> v_written_count
     or cardinality(p_marks) <> v_written_count
     or cardinality(p_feedback) <> v_written_count then
    raise exception 'Provide one mark and feedback entry for every written question';
  end if;
  if (
    select count(distinct version_id)
    from unnest(p_question_version_ids) as supplied(version_id)
  ) <> v_written_count then
    raise exception 'Written question versions must be unique';
  end if;

  insert into public.attempt_answers (attempt_id, question_id, question_version_id, locked_at)
  select v_attempt.id, aq.question_id, aq.question_version_id,
         coalesce(v_attempt.submitted_at, now())
  from public.assessment_questions aq
  where aq.assessment_id = v_attempt.assessment_id
  on conflict (attempt_id, question_version_id) do nothing;

  for v_index in 1..v_written_count loop
    if p_marks[v_index] is null or char_length(coalesce(p_feedback[v_index], '')) > 10000 then
      raise exception 'Each written question requires a valid mark and feedback of at most 10000 characters';
    end if;

    select aa.id, coalesce(aq.marks_override, qv.marks)
    into v_answer_id, v_max_marks
    from public.assessment_questions aq
    join public.question_versions qv on qv.id = aq.question_version_id
    join public.attempt_answers aa
      on aa.attempt_id = v_attempt.id
     and aa.question_version_id = aq.question_version_id
    where aq.assessment_id = v_attempt.assessment_id
      and aq.question_version_id = p_question_version_ids[v_index]
      and qv.question_type <> 'mcq';

    if not found then
      raise exception 'A supplied question is not a written question in this assessment';
    end if;
    if p_marks[v_index] < 0 or p_marks[v_index] > v_max_marks then
      raise exception 'A written mark is outside the allowed question maximum';
    end if;

    select am.id into v_ai_marking_id
    from public.ai_markings am
    where am.attempt_answer_id = v_answer_id
    order by am.created_at desc, am.id desc
    limit 1;

    insert into public.teacher_reviews (
      attempt_answer_id, ai_marking_id, teacher_id, final_marks, feedback
    ) values (
      v_answer_id,
      v_ai_marking_id,
      v_teacher,
      p_marks[v_index],
      coalesce(btrim(p_feedback[v_index]), '')
    );
    v_teacher_marks := v_teacher_marks + p_marks[v_index];
  end loop;

  select coalesce(sum(aa.auto_awarded_marks), 0) into v_auto_marks
  from public.attempt_answers aa
  join public.question_versions qv on qv.id = aa.question_version_id
  where aa.attempt_id = v_attempt.id and qv.question_type = 'mcq';

  update public.attempts
  set status = 'marked',
      awarded_marks = v_auto_marks + v_teacher_marks,
      final_mark_source = 'teacher',
      marked_at = now(),
      marked_by = v_teacher,
      examiner_comment = nullif(btrim(p_examiner_comment), ''),
      updated_at = now()
  where id = v_attempt.id
  returning * into v_attempt;

  insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
  values (
    v_teacher,
    'attempt_marked',
    'attempt',
    v_attempt.public_id::text,
    jsonb_build_object(
      'assessmentId', v_attempt.assessment_id,
      'studentId', v_attempt.student_id,
      'markedAt', v_attempt.marked_at,
      'awardedMarks', v_attempt.awarded_marks,
      'maxMarks', v_attempt.max_marks,
      'markSource', v_attempt.final_mark_source,
      'writtenQuestionCount', v_written_count,
      'reviewedAiReport', v_attempt.ai_marked_at is not null
    )
  );

  return private.build_attempt_payload(v_attempt.id);
end;
$$;

revoke all on function private.build_attempt_payload(bigint) from public, anon, authenticated;
revoke all on function public.finalize_attempt_marking(
  uuid, bigint[], numeric[], text[], text
) from public, anon, authenticated;
grant execute on function public.finalize_attempt_marking(
  uuid, bigint[], numeric[], text[], text
) to authenticated;

notify pgrst, 'reload schema';
