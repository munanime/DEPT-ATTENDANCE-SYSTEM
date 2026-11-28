-- Historical rollback 002. Restores the original policy without is_ended check.
BEGIN;
DROP POLICY IF EXISTS "Students can insert their own attendance" ON public.attendance;
CREATE POLICY "Students can insert their own attendance" ON public.attendance
FOR INSERT TO authenticated WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
        SELECT 1 FROM public.sessions s
        INNER JOIN public.course_enrollments ce ON ce.course_id = s.course_id
        WHERE s.id = attendance.session_id
          AND s.is_active = true
          AND ce.student_id = auth.uid()
    )
);
COMMIT;
