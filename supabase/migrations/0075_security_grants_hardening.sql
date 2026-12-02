-- Kinlo · 0075 · security grants hardening (audit 2 Dec 2026: K-S1, K-S8, K-S15)
--
-- NOT APPLIED to any database yet. Idempotent: safe to run twice.
-- Rollback: supabase/rollback/0075_rollback.sql
--
-- K-S1  Any circle member could UPDATE groups.created_by (column grant) and then
--       DELETE the circle through policy groups_delete_creator, cascading the
--       whole ledger. The only client-side write to groups is
--       lib/groups.ts renameGroup(): .update({ title, category }). Everything
--       else goes through SECURITY DEFINER RPCs (create_group,
--       set_group_simplification, remove_group_member), which are unaffected.
--       So: UPDATE is limited to (title, category) for authenticated, none for anon.
--       INSERT / DELETE grants on groups are left alone (not in scope of this fix).
--
-- K-S8  (a) TRUNCATE, REFERENCES, TRIGGER are never used by the app on any public
--           table: revoked from anon and authenticated. SELECT/INSERT/UPDATE/DELETE
--           are NOT touched here (RLS and the existing policies stay as they are).
--       (b) EXECUTE on functions that are only ever run as triggers or from other
--           SECURITY DEFINER functions is removed from anon AND PUBLIC (anon also
--           inherits PUBLIC, so revoking only "anon" would change nothing for the
--           ones that still carry =X). authenticated and service_role keep EXECUTE.
--           Trigger functions do not need EXECUTE at fire time.
--       KEPT for anon on purpose (RLS policies call them as the calling role, and
--       activity_events_select is a PUBLIC-role policy; see 0014 / 0024):
--         can_see_transaction, can_write_transaction, is_friend_of, is_group_member,
--         shares_group_with, shares_transaction_with, user_has_split_in
--       KEPT, as 0024 decided (signup path / event trigger, no gain):
--         handle_new_user, rls_auto_enable
--
-- K-S15 touch_updated_at() has a mutable search_path. Its body only does
--       NEW.updated_at := NOW() (pg_catalog), so pinning it changes nothing.

BEGIN;

-- K-S1 -----------------------------------------------------------------------
REVOKE UPDATE ON public.groups FROM anon, authenticated;
GRANT  UPDATE (title, category) ON public.groups TO authenticated;

-- K-S8 (a) -------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS tbl
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON %s FROM anon, authenticated', r.tbl);
  END LOOP;
END $$;

-- K-S8 (b) -------------------------------------------------------------------
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.emit_membership_event()',
    'public.emit_transaction_event()',
    'public.guard_group_member_removal()',
    'public.update_personal_log_streak()',
    'public.recurring_expenses_cap()',
    'public.touch_updated_at()',
    'public.recalculate_group_settlements(uuid)',
    'public.recalculate_pair_settlements(uuid)',
    'public.get_group_members(uuid)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END IF;
  END LOOP;
END $$;

-- K-S15 ----------------------------------------------------------------------
ALTER FUNCTION public.touch_updated_at() SET search_path = public, pg_temp;

COMMIT;

-- VERIFY (read-only):
--   SELECT has_table_privilege('authenticated','public.groups','UPDATE');          -- false (table-wide)
--   SELECT has_column_privilege('authenticated','public.groups','title','UPDATE'); -- true
--   SELECT has_column_privilege('authenticated','public.groups','created_by','UPDATE'); -- false
--   SELECT has_function_privilege('anon','public.recalculate_group_settlements(uuid)','EXECUTE'); -- false
