/*
  GRINDxGAMING Ledger migration — Supabase PostgreSQL
  Safe to run once or repeatedly against the existing public schema.
  Existing billing rows are preserved.
*/

ALTER TABLE public.billing
  ADD COLUMN IF NOT EXISTS isdeleted BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.billing
  ADD COLUMN IF NOT EXISTS replacesbillingid BIGINT NULL;

ALTER TABLE public.billing
  ADD COLUMN IF NOT EXISTS editreason VARCHAR(500) NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_billing_replacesbilling'
      AND conrelid = 'public.billing'::regclass
  ) THEN
    ALTER TABLE public.billing
      ADD CONSTRAINT fk_billing_replacesbilling
      FOREIGN KEY (replacesbillingid)
      REFERENCES public.billing(billingid);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_billing_onecurrentversionpersession
  ON public.billing(sessionid)
  WHERE isdeleted = FALSE;

CREATE INDEX IF NOT EXISTS ix_billing_currentsession
  ON public.billing(sessionid, billingid DESC)
  INCLUDE (isdeleted, totalamount);

CREATE INDEX IF NOT EXISTS ix_billing_createdat
  ON public.billing(createdat DESC);

-- The application stores timestamp-without-time-zone values in India local time.
ALTER TABLE public.playstations
  ALTER COLUMN createdat SET DEFAULT timezone('Asia/Kolkata', CURRENT_TIMESTAMP);
ALTER TABLE public.sessions
  ALTER COLUMN createdat SET DEFAULT timezone('Asia/Kolkata', CURRENT_TIMESTAMP);
ALTER TABLE public.billing
  ALTER COLUMN createdat SET DEFAULT timezone('Asia/Kolkata', CURRENT_TIMESTAMP);
