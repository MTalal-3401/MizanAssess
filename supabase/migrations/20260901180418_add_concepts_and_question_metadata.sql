-- MizanAssess Pilot v1.0 foundation migration
-- Add Unit -> Concept -> Question hierarchy without renaming existing chapter tables yet

CREATE TABLE IF NOT EXISTS public.concepts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    chapter_id bigint NOT NULL REFERENCES public.chapters(id) ON DELETE CASCADE,
    name text NOT NULL,
    description text,
    learning_objective text,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS concepts_chapter_id_idx ON public.concepts(chapter_id);

ALTER TABLE public.questions
ADD COLUMN IF NOT EXISTS concept_id bigint REFERENCES public.concepts(id) ON DELETE SET NULL;

ALTER TABLE public.question_versions
ADD COLUMN IF NOT EXISTS concept_id bigint REFERENCES public.concepts(id) ON DELETE SET NULL;

ALTER TABLE public.performance_snapshots
ADD COLUMN IF NOT EXISTS concept_id bigint REFERENCES public.concepts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS questions_concept_id_idx ON public.questions(concept_id);
CREATE INDEX IF NOT EXISTS question_versions_concept_id_idx ON public.question_versions(concept_id);
CREATE INDEX IF NOT EXISTS performance_snapshots_concept_id_idx ON public.performance_snapshots(concept_id);

-- Enable RLS on new table. Policies will be added consistently with existing teacher/student policies in frontend/backend update.
ALTER TABLE public.concepts ENABLE ROW LEVEL SECURITY;
