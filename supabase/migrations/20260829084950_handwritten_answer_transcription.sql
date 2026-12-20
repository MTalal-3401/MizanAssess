create or replace function public.claim_attempt_ai_transcription(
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
  where at.public_id = p_attempt_public_id
    and at.student_id = p_student_id
  for update;

  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'submitted' then
    raise exception 'Only a submitted attempt can be transcribed before AI marking';
  end if;

  return jsonb_build_object(
    'attemptId', v_attempt.id,
    'attemptPublicId', v_attempt.public_id,
    'studentId', v_attempt.student_id,
    'assessmentId', v_attempt.assessment_id,
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'answerId', aa.id,
          'questionVersionId', qv.id,
          'displayQuestionNumber', aq.position,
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
        and qv.question_type in ('short', 'case_study')
        and nullif(btrim(coalesce(aa.text_answer, '')), '') is null
        and exists (
          select 1
          from public.attempt_files af
          where af.attempt_id = v_attempt.id
            and af.question_version_id = qv.id
            and af.deleted_at is null
        )
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.save_attempt_ai_transcripts(
  p_attempt_id bigint,
  p_student_id uuid,
  p_transcripts jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.attempts%rowtype;
  v_expected integer;
  v_received integer;
  v_item jsonb;
  v_question_version_id bigint;
  v_transcript text;
  v_confidence numeric(5,4);
  v_unclear_segments jsonb;
  v_saved integer := 0;
  v_low_confidence integer := 0;
begin
  if jsonb_typeof(p_transcripts) <> 'array' then
    raise exception 'Transcription results must be an array';
  end if;

  select at.* into v_attempt
  from public.attempts at
  where at.id = p_attempt_id
    and at.student_id = p_student_id
  for update;

  if not found then
    raise exception 'Attempt not found';
  end if;
  if v_attempt.status <> 'submitted' then
    raise exception 'Only a submitted attempt can receive transcripts before AI marking';
  end if;

  select count(*) into v_expected
  from public.assessment_questions aq
  join public.question_versions qv on qv.id = aq.question_version_id
  join public.attempt_answers aa
    on aa.attempt_id = v_attempt.id
   and aa.question_version_id = qv.id
  where aq.assessment_id = v_attempt.assessment_id
    and qv.question_type in ('short', 'case_study')
    and nullif(btrim(coalesce(aa.text_answer, '')), '') is null
    and exists (
      select 1
      from public.attempt_files af
      where af.attempt_id = v_attempt.id
        and af.question_version_id = qv.id
        and af.deleted_at is null
    );

  select count(*) into v_received
  from jsonb_array_elements(p_transcripts);

  if v_received <> v_expected then
    raise exception 'The AI transcript does not cover every handwritten answer';
  end if;

  for v_item in select value from jsonb_array_elements(p_transcripts)
  loop
    v_question_version_id := nullif(v_item ->> 'question_version_id', '')::bigint;
    v_transcript := btrim(coalesce(v_item ->> 'transcript', ''));
    v_confidence := coalesce(nullif(v_item ->> 'confidence', '')::numeric, 0);
    v_unclear_segments := coalesce(v_item -> 'unclear_segments', '[]'::jsonb);

    if v_question_version_id is null then
      raise exception 'A transcript is missing its written question';
    end if;
    if v_transcript = '' then
      v_transcript := '[no readable handwriting detected]';
    end if;
    if char_length(v_transcript) > 100000 then
      raise exception 'A transcript exceeds the maximum answer length';
    end if;
    if v_confidence < 0 or v_confidence > 1 then
      raise exception 'A transcript confidence value is invalid';
    end if;
    if jsonb_typeof(v_unclear_segments) <> 'array' then
      raise exception 'Unclear transcript segments must be an array';
    end if;

    update public.attempt_answers aa
    set text_answer = v_transcript,
        updated_at = now()
    where aa.attempt_id = v_attempt.id
      and aa.question_version_id = v_question_version_id
      and nullif(btrim(coalesce(aa.text_answer, '')), '') is null
      and exists (
        select 1
        from public.assessment_questions aq
        join public.question_versions qv on qv.id = aq.question_version_id
        where aq.assessment_id = v_attempt.assessment_id
          and aq.question_version_id = v_question_version_id
          and qv.question_type in ('short', 'case_study')
      )
      and exists (
        select 1
        from public.attempt_files af
        where af.attempt_id = v_attempt.id
          and af.question_version_id = v_question_version_id
          and af.deleted_at is null
      );

    if not found then
      raise exception 'A handwritten answer could not be matched to the submitted attempt';
    end if;

    v_saved := v_saved + 1;
    if v_confidence < 0.7000 or jsonb_array_length(v_unclear_segments) > 0 then
      v_low_confidence := v_low_confidence + 1;
    end if;
  end loop;

  if v_saved > 0 then
    insert into public.audit_events (actor_id, event_type, entity_type, entity_id, details)
    values (
      p_student_id,
      'attempt_answers_transcribed',
      'attempt',
      v_attempt.public_id::text,
      jsonb_build_object(
        'transcribedQuestionCount', v_saved,
        'lowConfidenceQuestionCount', v_low_confidence,
        'source', 'uploaded_answer_pages'
      )
    );
  end if;

  return v_saved;
end;
$$;

revoke all on function public.claim_attempt_ai_transcription(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.save_attempt_ai_transcripts(bigint, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_attempt_ai_transcription(uuid, uuid) to service_role;
grant execute on function public.save_attempt_ai_transcripts(bigint, uuid, jsonb) to service_role;
