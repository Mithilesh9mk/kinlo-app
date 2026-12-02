-- Rollback for 0075_security_grants_hardening.sql. Restores the previous live grants.
BEGIN;

GRANT UPDATE ON public.groups TO anon, authenticated;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.oid::regclass AS tbl
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('GRANT TRUNCATE, REFERENCES, TRIGGER ON %s TO anon, authenticated', r.tbl);
  END LOOP;
END $$;

-- Previous state: PUBLIC EXECUTE on all nine; anon also had an explicit EXECUTE on
-- the six trigger functions (not on get_group_members / recalculate_*, which
-- 0024 had already revoked from anon explicitly).
GRANT EXECUTE ON FUNCTION public.get_group_members(uuid)              TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.recalculate_group_settlements(uuid)  TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.recalculate_pair_settlements(uuid)   TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.emit_membership_event()       TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.emit_transaction_event()      TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_group_member_removal()  TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_personal_log_streak()  TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.recurring_expenses_cap()      TO PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_updated_at()            TO PUBLIC, anon;

ALTER FUNCTION public.touch_updated_at() RESET search_path;

COMMIT;
