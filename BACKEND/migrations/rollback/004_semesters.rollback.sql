-- Rollback 004: removes semester references and semester metadata.
-- Existing course/session/enrollment rows remain, but semester associations are removed.
BEGIN;
DROP POLICY IF EXISTS semesters_admin_delete ON public.semesters;
DROP POLICY IF EXISTS semesters_admin_update ON public.semesters;
DROP POLICY IF EXISTS semesters_admin_insert ON public.semesters;
DROP POLICY IF EXISTS semesters_select_authenticated ON public.semesters;
ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS sessions_semester_id_fkey;
ALTER TABLE public.course_enrollments DROP CONSTRAINT IF EXISTS course_enrollments_semester_id_fkey;
ALTER TABLE public.courses DROP CONSTRAINT IF EXISTS courses_semester_id_fkey;
DROP INDEX IF EXISTS public.sessions_semester_id_idx;
DROP INDEX IF EXISTS public.course_enrollments_semester_id_idx;
DROP INDEX IF EXISTS public.courses_semester_id_idx;
ALTER TABLE public.sessions DROP COLUMN IF EXISTS semester_id;
ALTER TABLE public.course_enrollments DROP COLUMN IF EXISTS semester_id;
ALTER TABLE public.courses DROP COLUMN IF EXISTS semester_id;
DROP TABLE IF EXISTS public.semesters;
COMMIT;
