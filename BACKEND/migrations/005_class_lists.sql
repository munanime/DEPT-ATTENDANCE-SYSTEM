-- ============================================================
-- 005_class_lists.sql
-- Adds lecturer/admin-managed class lists by course, semester
-- and academic level. This migration is additive and preserves
-- all existing attendance, profile, course and enrolment records.
--
-- Academic session is stored in semesters.academic_year.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.class_lists (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
    semester_id UUID NOT NULL REFERENCES public.semesters(id) ON DELETE RESTRICT,
    academic_level VARCHAR(20) NOT NULL
        CHECK (academic_level IN ('100 Level', '200 Level', '300 Level', '400 Level')),
    uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT class_lists_course_semester_level_key
        UNIQUE (course_id, semester_id, academic_level)
);

CREATE TABLE IF NOT EXISTS public.class_list_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    class_list_id UUID NOT NULL REFERENCES public.class_lists(id) ON DELETE RESTRICT,
    reg_number VARCHAR(80) NOT NULL,
    full_name VARCHAR(200) NOT NULL,
    student_id UUID NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    removed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT class_list_entries_reg_number_format
        CHECK (reg_number <> '' AND reg_number = UPPER(BTRIM(reg_number))),
    CONSTRAINT class_list_entries_full_name_not_empty
        CHECK (full_name <> '' AND full_name = BTRIM(full_name)),
    CONSTRAINT class_list_entries_list_reg_number_key
        UNIQUE (class_list_id, reg_number)
);

CREATE INDEX IF NOT EXISTS class_lists_course_semester_idx
    ON public.class_lists (course_id, semester_id);

CREATE INDEX IF NOT EXISTS class_list_entries_student_active_idx
    ON public.class_list_entries (student_id, is_active);

CREATE INDEX IF NOT EXISTS class_list_entries_reg_number_idx
    ON public.class_list_entries (reg_number);

-- Enable RLS. Mutations will be performed by authenticated,
-- role-checked Express routes using the server-only service-role key.
ALTER TABLE public.class_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_list_entries ENABLE ROW LEVEL SECURITY;

-- Staff can view lists only for courses they administer or teach.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'class_lists'
          AND policyname = 'class_lists_staff_select'
    ) THEN
        CREATE POLICY class_lists_staff_select
            ON public.class_lists
            FOR SELECT
            TO authenticated
            USING (public.is_admin() OR public.is_course_lecturer(course_id));
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'class_list_entries'
          AND policyname = 'class_list_entries_authorized_select'
    ) THEN
        CREATE POLICY class_list_entries_authorized_select
            ON public.class_list_entries
            FOR SELECT
            TO authenticated
            USING (
                student_id = auth.uid()
                OR public.is_admin()
                OR EXISTS (
                    SELECT 1
                    FROM public.class_lists cl
                    WHERE cl.id = class_list_entries.class_list_id
                      AND public.is_course_lecturer(cl.course_id)
                )
            );
    END IF;
END
$$;

-- Do not expose write access to browser-authenticated users.
-- Express routes will validate the caller's role and course ownership
-- before using the service-role client for roster mutations.
REVOKE ALL ON TABLE public.class_lists FROM anon, authenticated;
REVOKE ALL ON TABLE public.class_list_entries FROM anon, authenticated;
GRANT SELECT ON TABLE public.class_lists TO authenticated;
GRANT SELECT ON TABLE public.class_list_entries TO authenticated;
GRANT ALL ON TABLE public.class_lists TO service_role;
GRANT ALL ON TABLE public.class_list_entries TO service_role;

COMMIT;
