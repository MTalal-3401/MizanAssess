-- MizanAssess Pilot v1.0
-- Question bank enhancements: concept mapping and active question control

ALTER TABLE IF EXISTS public.questions
ADD COLUMN IF NOT EXISTS concept_id uuid REFERENCES public.concepts(id),
ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;

ALTER TABLE IF EXISTS public.question_versions
ADD COLUMN IF NOT EXISTS concept_id uuid REFERENCES public.concepts(id);

COMMENT ON COLUMN public.questions.active IS 'Controls whether a question is available for assessment creation. Defaults to active.';
COMMENT ON COLUMN public.questions.concept_id IS 'Learning concept assessed by this question. Used for AI diagnostics and summaries.';
