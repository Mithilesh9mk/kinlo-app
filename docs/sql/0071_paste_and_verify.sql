-- Kinlo · 0071 · paste and verify
--
-- Companion to supabase/migrations/0071_push_token_coupon_billing_events_hardening.sql,
-- which refers to this file. Run in the Supabase SQL editor by the owner.
--
-- 1. APPLY: paste the whole migration file. It is idempotent: running it
--    again changes nothing that is already in place.
--
-- 2. RE-RUN THE billing_events FOREIGN KEY: only needed if 0071 was applied
--    before 0063 (the migration skipped this step with a NOTICE). Apply 0063,
--    then run section 2 below. Safe to run more than once.
--
-- 3. VERIFY: read-only queries. Expected results are in the comments.
--
-- Minting a replacement owner coupon is deliberately NOT in this file: the
-- repo is public, so a code written here would be published. Create it in
-- the SQL editor and do not commit it.

-- ---------------------------------------------------------------------------
-- 2. billing_events -> auth.users foreign key (same as section 3 of 0071)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_orphans int;
BEGIN
  IF to_regclass('public.billing_events') IS NULL THEN
    RAISE NOTICE 'billing_events does not exist yet; apply 0063 first';
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.billing_events'::regclass
      AND conname = 'billing_events_user_id_fkey'
  ) THEN
    RAISE NOTICE 'billing_events_user_id_fkey already present; nothing to do';
    RETURN;
  END IF;

  DELETE FROM public.billing_events b
   WHERE NOT EXISTS (SELECT 1 FROM auth.users a WHERE a.id = b.user_id);
  GET DIAGNOSTICS v_orphans = ROW_COUNT;
  RAISE NOTICE 'removed % orphaned billing_events row(s)', v_orphans;

  ALTER TABLE public.billing_events
    ADD CONSTRAINT billing_events_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
END $$;

-- ---------------------------------------------------------------------------
-- 3. VERIFY (read-only)
-- ---------------------------------------------------------------------------

-- 3a. Clients cannot read push_token. Expected: false, false.
SELECT
  has_column_privilege('authenticated', 'public.users', 'push_token', 'SELECT') AS authenticated_can_read_token,
  has_column_privilege('anon',          'public.users', 'push_token', 'SELECT') AS anon_can_read_token;

-- 3b. Clients can still read every other users column. Expected: no rows.
SELECT a.attname AS column_not_readable_by_authenticated
FROM pg_attribute a
WHERE a.attrelid = 'public.users'::regclass
  AND a.attnum > 0
  AND NOT a.attisdropped
  AND a.attname <> 'push_token'
  AND NOT has_column_privilege('authenticated', 'public.users', a.attname, 'SELECT');

-- 3c. Clients can still write their own token (UPDATE grant untouched).
--     Expected: true.
SELECT has_column_privilege('authenticated', 'public.users', 'push_token', 'UPDATE') AS authenticated_can_write_token;

-- 3d. No active, unredeemed owner coupon remains. Expected: 0.
SELECT count(*) AS active_owner_coupons
FROM public.coupon_codes
WHERE note = 'owner coupon'
  AND active
  AND redeemed_count < max_redemptions;

-- 3e. billing_events foreign key is in place (once 0063 is applied).
--     Expected: one row, confdeltype = 'c' (ON DELETE CASCADE).
SELECT conname, confdeltype
FROM pg_constraint
WHERE conname = 'billing_events_user_id_fkey';
