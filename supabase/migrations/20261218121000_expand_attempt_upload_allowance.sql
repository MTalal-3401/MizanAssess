-- Increase handwritten answer storage allowance to 100 MiB per assessment.
-- Remove per-question page-count restriction; preserve 10 MiB per stored file,
-- existing attempt/student ownership guards, validation, and audit trail.
-- Existing grants and security-definer search_path are unchanged.
CREATE OR REPLACE FUNCTION public.register_attempt_file(p_attempt_public_id uuid, p_question_version_id bigint, p_storage_path text, p_original_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_student uuid := (select auth.uid());
  v_attempt public.attempts%rowtype;
  v_object_metadata jsonb;
  v_content_type text;
  v_size_bytes bigint;
  v_file public.attempt_files%rowtype;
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

  select coalesce(sum(size_bytes), 0)
  into v_attempt_file_bytes
  from public.attempt_files af
  where af.attempt_id = v_attempt.id and af.deleted_at is null;

  if v_attempt_file_bytes + v_size_bytes > 104857600 then
    raise exception 'Uploaded pages for one attempt cannot exceed 100 MB in total';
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
$function$;
