-- Rollback 003: removes only the notifications feature objects.
-- This permanently removes notification rows created after Migration 003.
BEGIN;
DROP POLICY IF EXISTS notifications_admin_delete ON public.notifications;
DROP POLICY IF EXISTS notifications_admin_insert ON public.notifications;
DROP POLICY IF EXISTS notifications_update_own ON public.notifications;
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
DROP TABLE IF EXISTS public.notifications;
COMMIT;
