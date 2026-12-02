-- Rollback for 0075_security_grants_hardening.sql. Restores the previous live grants.
BEGIN;

GRANT UPDATE ON public.groups TO anon, authenticated;

-- Exact pre-0075 live grants (read from the live catalog on 2026-12-02).
-- Explicit lists on purpose: a blanket loop would grant TRUNCATE on tables
-- that never had it (for example transactions or coupon_codes).
GRANT TRUNCATE, REFERENCES, TRIGGER ON
  public._settlement_repair_log, public.activity_events, public.connection_requests,
  public.debt_nudges, public.delete_account_attempts, public.expense_drafts,
  public.friendships, public.group_members, public.groups, public.personal_reminders,
  public.personal_transactions, public.push_notify_attempts, public.receipt_parse_attempts,
  public.simplified_settlements, public.users
  TO anon, authenticated;
GRANT REFERENCES, TRIGGER ON
  public.transaction_payers, public.transaction_splits, public.transactions
  TO anon, authenticated;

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
