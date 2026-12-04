-- Rollback for 0076_monthly_budget_sms_source.sql.
-- Only safe once no row has source = 'sms'. This file refuses to run otherwise:
-- delete those rows first (the app's "Delete expenses added from SMS" does that)
-- or re-label them yourself, then run it again.
BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.personal_transactions WHERE source = 'sms') THEN
    RAISE EXCEPTION 'ABORT 0076 rollback: personal_transactions still has source = ''sms'' rows; delete or re-label them first';
  END IF;
END $$;

DROP INDEX IF EXISTS public.personal_transactions_user_source_ref_uidx;

ALTER TABLE public.personal_transactions
  DROP CONSTRAINT IF EXISTS personal_transactions_source_ref_check;
ALTER TABLE public.personal_transactions
  DROP COLUMN IF EXISTS source_ref;

ALTER TABLE public.personal_transactions
  DROP CONSTRAINT IF EXISTS personal_transactions_source_check;
ALTER TABLE public.personal_transactions
  ADD CONSTRAINT personal_transactions_source_check
  CHECK (source IN ('manual', 'screenshot'));

DROP TABLE IF EXISTS public.user_budgets;

COMMIT;
