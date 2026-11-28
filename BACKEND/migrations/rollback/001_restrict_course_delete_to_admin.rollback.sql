-- Historical rollback 001. Run only if intentionally restoring lecturer deletion.
BEGIN;
DROP POLICY IF EXISTS courses_admin_delete ON public.courses;
CREATE POLICY courses_lecturer_delete ON public.courses
FOR DELETE TO authenticated USING (is_admin() OR is_course_lecturer(id));
COMMIT;
