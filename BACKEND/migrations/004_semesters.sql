-- Migration 004: semester support
-- Adds nullable references and backfills existing records into a legacy semester.
-- No existing rows are deleted and no existing columns are replaced.

BEGIN;

CREATE TABLE IF NOT EXISTS public.semesters (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    semester_name varchar(100) NOT NULL,
    academic_year varchar(30) NOT NULL,
    starts_on date,
    ends_on date,
    is_active boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT semesters_dates_check CHECK (starts_on IS NULL OR ends_on IS NULL OR starts_on <= ends_on),
    CONSTRAINT semesters_name_year_key UNIQUE (semester_name, academic_year)
);

ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS semester_id uuid;
ALTER TABLE public.sessions ADD COLUMN IF NOT EXISTS semester_id uuid;
ALTER TABLE public.course_enrollments ADD COLUMN IF NOT EXISTS semester_id uuid;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'courses_semester_id_fkey' AND conrelid = 'public.courses'::regclass) THEN
        ALTER TABLE public.courses ADD CONSTRAINT courses_semester_id_fkey FOREIGN KEY (semester_id) REFERENCES public.semesters(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_semester_id_fkey' AND conrelid = 'public.sessions'::regclass) THEN
        ALTER TABLE public.sessions ADD CONSTRAINT sessions_semester_id_fkey FOREIGN KEY (semester_id) REFERENCES public.semesters(id) ON DELETE SET NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'course_enrollments_semester_id_fkey' AND conrelid = 'public.course_enrollments'::regclass) THEN
        ALTER TABLE public.course_enrollments ADD CONSTRAINT course_enrollments_semester_id_fkey FOREIGN KEY (semester_id) REFERENCES public.semesters(id) ON DELETE SET NULL;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS courses_semester_id_idx ON public.courses(semester_id);
CREATE INDEX IF NOT EXISTS sessions_semester_id_idx ON public.sessions(semester_id);
CREATE INDEX IF NOT EXISTS course_enrollments_semester_id_idx ON public.course_enrollments(semester_id);

-- A neutral legacy bucket avoids guessing the current academic year.
INSERT INTO public.semesters (semester_name, academic_year, is_active)
VALUES ('Legacy Semester', 'Legacy', true)
ON CONFLICT (semester_name, academic_year) DO NOTHING;

-- Backfill every existing course and its related sessions/enrollments.
UPDATE public.courses
SET semester_id = (
    SELECT id FROM public.semesters
    WHERE semester_name = 'Legacy Semester' AND academic_year = 'Legacy'
)
WHERE semester_id IS NULL;

UPDATE public.sessions s
SET semester_id = c.semester_id
FROM public.courses c
WHERE s.course_id = c.id AND s.semester_id IS NULL;

UPDATE public.course_enrollments ce
SET semester_id = c.semester_id
FROM public.courses c
WHERE ce.course_id = c.id AND ce.semester_id IS NULL;

ALTER TABLE public.semesters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS semesters_select_authenticated ON public.semesters;
CREATE POLICY semesters_select_authenticated ON public.semesters
    FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS semesters_admin_insert ON public.semesters;
CREATE POLICY semesters_admin_insert ON public.semesters
    FOR INSERT TO authenticated WITH CHECK (is_admin());

DROP POLICY IF EXISTS semesters_admin_update ON public.semesters;
CREATE POLICY semesters_admin_update ON public.semesters
    FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());

DROP POLICY IF EXISTS semesters_admin_delete ON public.semesters;
CREATE POLICY semesters_admin_delete ON public.semesters
    FOR DELETE TO authenticated USING (is_admin());

COMMIT;
