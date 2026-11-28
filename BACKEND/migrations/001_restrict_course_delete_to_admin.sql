-- Historical Migration 001 (already applied in the user's Supabase project).
BEGIN;
DROP POLICY IF EXISTS courses_lecturer_delete ON public.courses;
CREATE POLICY courses_admin_delete ON public.courses
FOR DELETE TO authenticated USING (is_admin());
COMMIT;
