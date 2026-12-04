-- Kinlo · 0076 · monthly budget table + SMS-sourced personal expenses
--
-- APPLIED to the live Kinlo database (project eassxzvjtttgdmxfgwia) on 4 Dec 2026 after a
-- rolled-back dry run, recorded as 0076_monthly_budget_sms_source. Verified: RLS on, 4
-- policies, anon cannot read, source check allows sms, unique index present, 0 rows with
-- a source_ref. Idempotent: safe to run twice.
-- Rollback: supabase/rollback/0076_rollback.sql
-- Plan: "Kinlo plan: SMS expense capture and monthly budget", section 4.1.
--
-- 1. user_budgets: one row per user (monthly amount + the day the month starts).
--    "Remove budget" in the app deletes the row. Private to the user, like
--    personal_transactions. user_id references auth.users (not public.users):
--    anonymize_my_account() keeps the public.users row, so a public.users FK would
--    never cascade. The delete-account function removes the auth login, which
--    removes the budget (same pattern as recurring_expenses, 0066).
-- 2. personal_transactions.source now also allows 'sms' (expenses the user
--    confirmed from a bank/UPI debit SMS suggestion, a later release).
--    Nothing writes 'sms' until that release ships; the budget UI does not need it.
-- 3. personal_transactions.source_ref: one-way SHA-256 (64 hex chars) of the
--    payment details, so the same payment cannot be added twice (two phones,
--    reinstall). Required when source = 'sms', otherwise null.
--    Unique per user while not null.
--
-- Not touched: transactions, splits, settlements, balances, sprout_stats, the
-- personal log streak trigger (0060).
--
-- RLS lives in this file (the ensure_rls event trigger from 0013 force-enables
-- RLS on new public tables; a table without policies looks permanently empty).

BEGIN;

-- 1. user_budgets -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_budgets (
  user_id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  monthly_amount   NUMERIC(12, 2) NOT NULL
                     CONSTRAINT user_budgets_amount_check
                     CHECK (monthly_amount > 0 AND monthly_amount <= 10000000),
  currency         CHAR(3)  NOT NULL DEFAULT 'INR',
  month_start_day  SMALLINT NOT NULL DEFAULT 1
                     CONSTRAINT user_budgets_start_day_check
                     CHECK (month_start_day BETWEEN 1 AND 28),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.user_budgets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_budgets_select ON public.user_budgets;
CREATE POLICY user_budgets_select ON public.user_budgets FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS user_budgets_insert ON public.user_budgets;
CREATE POLICY user_budgets_insert ON public.user_budgets FOR INSERT
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS user_budgets_update ON public.user_budgets;
CREATE POLICY user_budgets_update ON public.user_budgets FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS user_budgets_delete ON public.user_budgets;
CREATE POLICY user_budgets_delete ON public.user_budgets FOR DELETE
  USING (user_id = auth.uid());

-- Same posture as 0075: anon gets nothing; signed-in users get row access only
-- (no TRUNCATE / REFERENCES / TRIGGER).
REVOKE ALL ON public.user_budgets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_budgets TO authenticated;

DROP TRIGGER IF EXISTS user_budgets_touch_updated_at ON public.user_budgets;
CREATE TRIGGER user_budgets_touch_updated_at
  BEFORE UPDATE ON public.user_budgets
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_updated_at();

-- 2. personal_transactions.source allows 'sms' --------------------------------
-- The original check was declared inline on the column, so its name is
-- generated (personal_transactions_source_check on a normal install). Find any
-- CHECK that covers exactly the "source" column and replace it.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.personal_transactions'::regclass
      AND c.contype = 'c'
      AND a.attname = 'source'
      AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format('ALTER TABLE public.personal_transactions DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.personal_transactions
  DROP CONSTRAINT IF EXISTS personal_transactions_source_check;
ALTER TABLE public.personal_transactions
  ADD CONSTRAINT personal_transactions_source_check
  CHECK (source IN ('manual', 'screenshot', 'sms'));

-- 3. source_ref ----------------------------------------------------------------
ALTER TABLE public.personal_transactions
  ADD COLUMN IF NOT EXISTS source_ref TEXT;

ALTER TABLE public.personal_transactions
  DROP CONSTRAINT IF EXISTS personal_transactions_source_ref_check;
ALTER TABLE public.personal_transactions
  ADD CONSTRAINT personal_transactions_source_ref_check
  CHECK (
    (source = 'sms' AND source_ref IS NOT NULL AND source_ref ~ '^[0-9a-f]{64}$')
    OR (source <> 'sms' AND source_ref IS NULL)
  );

CREATE UNIQUE INDEX IF NOT EXISTS personal_transactions_user_source_ref_uidx
  ON public.personal_transactions (user_id, source_ref)
  WHERE source_ref IS NOT NULL;

COMMIT;

-- VERIFY (read-only, run after applying):
--   -- user_budgets: RLS on, exactly 4 policies. Expected: true, 4
--   SELECT c.relrowsecurity,
--          (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='user_budgets')
--     FROM pg_class c WHERE c.oid = 'public.user_budgets'::regclass;
--   -- anon has no access. Expected: false
--   SELECT has_table_privilege('anon', 'public.user_budgets', 'SELECT');
--   -- source check now lists sms. Expected: one row containing 'sms'
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conrelid='public.personal_transactions'::regclass AND conname='personal_transactions_source_check';
--   -- unique index present. Expected: 1 row
--   SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname='personal_transactions_user_source_ref_uidx';
--   -- existing rows untouched. Expected: 0
--   SELECT count(*) FROM public.personal_transactions WHERE source_ref IS NOT NULL;
