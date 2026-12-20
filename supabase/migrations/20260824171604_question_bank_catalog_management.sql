
grant select, insert, update, delete on table public.subjects to authenticated;
grant select, insert, update, delete on table public.chapters to authenticated;
grant usage, select on sequence public.subjects_id_seq to authenticated;
grant usage, select on sequence public.chapters_id_seq to authenticated;

drop policy if exists "staff create subjects" on public.subjects;
drop policy if exists "staff update subjects" on public.subjects;
drop policy if exists "staff delete subjects" on public.subjects;
create policy "staff create subjects"
on public.subjects for insert
to authenticated
with check ((select private.is_staff()));
create policy "staff update subjects"
on public.subjects for update
to authenticated
using ((select private.is_staff()))
with check ((select private.is_staff()));
create policy "staff delete subjects"
on public.subjects for delete
to authenticated
using ((select private.is_staff()));

drop policy if exists "staff create chapters" on public.chapters;
drop policy if exists "staff update chapters" on public.chapters;
drop policy if exists "staff delete chapters" on public.chapters;
create policy "staff create chapters"
on public.chapters for insert
to authenticated
with check ((select private.is_staff()));
create policy "staff update chapters"
on public.chapters for update
to authenticated
using ((select private.is_staff()))
with check ((select private.is_staff()));
create policy "staff delete chapters"
on public.chapters for delete
to authenticated
using ((select private.is_staff()));

create or replace function public.import_question_batch(
  p_file_name text,
  p_file_sha256 text,
  p_rows jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  batch_id bigint;
  row_data jsonb;
  subject_id_value bigint;
  chapter_id_value bigint;
  question_id_value bigint;
  existing_question_id bigint;
  inserted_count integer := 0;
  updated_count integer := 0;
  option_data record;
  requirement_data jsonb;
  correct_option_index integer;
begin
  if (select auth.uid()) is null or not private.is_staff() then
    raise exception 'Teacher access is required';
  end if;

  if jsonb_typeof(p_rows) <> 'array'
     or jsonb_array_length(p_rows) = 0
     or jsonb_array_length(p_rows) > 500 then
    raise exception 'Question rows must be a non-empty array of no more than 500 items';
  end if;

  if nullif(btrim(p_file_name), '') is null
     or nullif(btrim(p_file_sha256), '') is null then
    raise exception 'The import file name and SHA-256 are required';
  end if;

  insert into public.question_import_batches (
    file_name,
    file_sha256,
    status,
    total_rows,
    valid_rows,
    invalid_rows,
    imported_by
  )
  values (
    btrim(p_file_name),
    lower(btrim(p_file_sha256)),
    'validated',
    jsonb_array_length(p_rows),
    jsonb_array_length(p_rows),
    0,
    (select auth.uid())
  )
  returning id into batch_id;

  for row_data in
    select value from jsonb_array_elements(p_rows)
  loop
    subject_id_value := null;
    chapter_id_value := null;
    existing_question_id := null;

    if nullif(btrim(row_data ->> 'externalId'), '') is null then
      raise exception 'Every question requires an External Question ID';
    end if;

    select s.id, c.id
      into subject_id_value, chapter_id_value
    from public.subjects s
    join public.chapters c on c.subject_id = s.id
    where upper(s.code) = upper(btrim(row_data ->> 'subjectCode'))
      and upper(c.code) = upper(btrim(row_data ->> 'chapterCode'))
      and s.active
      and c.active;

    if subject_id_value is null or chapter_id_value is null then
      raise exception 'Invalid or archived subject and chapter combination for %', row_data ->> 'externalId';
    end if;

    if coalesce(row_data ->> 'type', '') not in ('mcq', 'short', 'case_study') then
      raise exception 'Invalid question type for %', row_data ->> 'externalId';
    end if;

    if row_data ->> 'type' = 'mcq' then
      if jsonb_typeof(row_data -> 'options') <> 'array'
         or jsonb_array_length(row_data -> 'options') < 2
         or jsonb_array_length(row_data -> 'options') > 4 then
        raise exception 'MCQ % must contain between two and four options', row_data ->> 'externalId';
      end if;
      correct_option_index := (row_data ->> 'correctOption')::integer;
      if correct_option_index < 0
         or correct_option_index >= jsonb_array_length(row_data -> 'options') then
        raise exception 'MCQ % must identify one valid correct option', row_data ->> 'externalId';
      end if;
    else
      correct_option_index := null;
    end if;

    if row_data ? 'requirements'
       and jsonb_typeof(row_data -> 'requirements') <> 'array' then
      raise exception 'Requirements must be an array for %', row_data ->> 'externalId';
    end if;

    select q.id
      into existing_question_id
    from public.questions q
    where q.external_id = upper(btrim(row_data ->> 'externalId'));

    insert into public.questions (
      external_id,
      subject_id,
      chapter_id,
      import_batch_id,
      topic,
      question_type,
      question_text,
      scenario,
      difficulty,
      marks,
      suggested_minutes,
      source,
      status,
      created_by
    )
    values (
      upper(btrim(row_data ->> 'externalId')),
      subject_id_value,
      chapter_id_value,
      batch_id,
      coalesce(nullif(btrim(row_data ->> 'topic'), ''), upper(btrim(row_data ->> 'externalId'))),
      row_data ->> 'type',
      btrim(row_data ->> 'question'),
      nullif(btrim(row_data ->> 'scenario'), ''),
      row_data ->> 'difficulty',
      (row_data ->> 'marks')::numeric,
      (row_data ->> 'suggestedMinutes')::integer,
      nullif(btrim(row_data ->> 'source'), ''),
      row_data ->> 'status',
      (select auth.uid())
    )
    on conflict (external_id) do update set
      subject_id = excluded.subject_id,
      chapter_id = excluded.chapter_id,
      import_batch_id = excluded.import_batch_id,
      topic = excluded.topic,
      question_type = excluded.question_type,
      question_text = excluded.question_text,
      scenario = excluded.scenario,
      difficulty = excluded.difficulty,
      marks = excluded.marks,
      suggested_minutes = excluded.suggested_minutes,
      source = excluded.source,
      status = excluded.status,
      updated_at = now()
    returning id into question_id_value;

    delete from public.question_options where question_id = question_id_value;
    delete from public.question_requirements where question_id = question_id_value;
    delete from public.question_solutions where question_id = question_id_value;

    if row_data ->> 'type' = 'mcq' then
      for option_data in
        select value, ordinality
        from jsonb_array_elements_text(row_data -> 'options') with ordinality
      loop
        insert into public.question_options (question_id, option_key, option_text)
        values (
          question_id_value,
          chr(64 + option_data.ordinality::integer),
          btrim(option_data.value)
        );
      end loop;
    end if;

    for requirement_data in
      select value
      from jsonb_array_elements(coalesce(row_data -> 'requirements', '[]'::jsonb))
    loop
      insert into public.question_requirements (
        question_id,
        label,
        requirement_text,
        marks,
        position
      )
      values (
        question_id_value,
        btrim(requirement_data ->> 'label'),
        btrim(requirement_data ->> 'text'),
        (requirement_data ->> 'marks')::numeric,
        (requirement_data ->> 'position')::integer
      );
    end loop;

    insert into public.question_solutions (
      question_id,
      correct_option,
      suggested_answer,
      marking_scheme
    )
    values (
      question_id_value,
      case when correct_option_index is not null then chr(65 + correct_option_index) else null end,
      coalesce(nullif(btrim(row_data ->> 'suggestedAnswer'), ''), 'No suggested answer supplied.'),
      coalesce(nullif(btrim(row_data ->> 'markingGuidance'), ''), 'Apply professional judgement consistently.')
    );

    if existing_question_id is null then
      inserted_count := inserted_count + 1;
    else
      updated_count := updated_count + 1;
    end if;
  end loop;

  update public.question_import_batches
  set status = 'imported'
  where id = batch_id;

  return jsonb_build_object(
    'batchId', batch_id,
    'insertedCount', inserted_count,
    'updatedCount', updated_count,
    'processedCount', inserted_count + updated_count
  );
end;
$function$;

revoke all on function public.import_question_batch(text, text, jsonb) from public;
revoke all on function public.import_question_batch(text, text, jsonb) from anon;
grant execute on function public.import_question_batch(text, text, jsonb) to authenticated;

comment on function public.import_question_batch(text, text, jsonb)
is 'Teacher-only transactional Question Bank insert/update used by the MizanAssess Excel importer.';
