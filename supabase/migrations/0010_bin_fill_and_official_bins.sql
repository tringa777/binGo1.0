-- Fill levels, capacity and locked "official" bins. Safe to re-run.
--
-- Official bins (is_official = TRUE) come from migrations, never from the app.
-- Any signed-in user can still report on them, but nobody using the app can
-- delete or edit them, or create a bin that claims to be official.
--
-- fill_percent is an ESTIMATE, there are no sensors:
--   * a report sets it: clean -> 0, half -> 50, full -> 100
--   * a deposit logged in the app raises it by (litres thrown / capacity)
--   * NULL means nobody has reported on this bin yet
-- The app stops trusting a level after 48 hours (src/lib/binFill.ts).

ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS name TEXT;
ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS capacity_liters INTEGER;
ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS fill_percent NUMERIC;
ALTER TABLE public.bins ADD COLUMN IF NOT EXISTS fill_updated_at TIMESTAMPTZ;

ALTER TABLE public.bins DROP CONSTRAINT IF EXISTS bins_source_check;
ALTER TABLE public.bins ADD CONSTRAINT bins_source_check
  CHECK (source IN ('current', 'manual', 'official'));

ALTER TABLE public.bins DROP CONSTRAINT IF EXISTS bins_kind_check;
ALTER TABLE public.bins ADD CONSTRAINT bins_kind_check
  CHECK (kind IN ('container', 'basket', 'bus_stop'));

ALTER TABLE public.bins DROP CONSTRAINT IF EXISTS bins_capacity_liters_check;
ALTER TABLE public.bins ADD CONSTRAINT bins_capacity_liters_check
  CHECK (capacity_liters BETWEEN 10 AND 20000);

ALTER TABLE public.bins DROP CONSTRAINT IF EXISTS bins_fill_percent_check;
ALTER TABLE public.bins ADD CONSTRAINT bins_fill_percent_check
  CHECK (fill_percent BETWEEN 0 AND 100);

-- ────────────────────────────────────────────────────────────────────────
-- Locking official bins
-- ────────────────────────────────────────────────────────────────────────

DROP POLICY IF EXISTS "Authenticated users can insert bins" ON public.bins;
CREATE POLICY "Authenticated users can insert bins" ON public.bins
  FOR INSERT TO authenticated
  WITH CHECK (NOT is_official AND source <> 'official');

DROP POLICY IF EXISTS "Any authenticated user can delete bins" ON public.bins;
CREATE POLICY "Any authenticated user can delete bins" ON public.bins
  FOR DELETE TO authenticated
  USING (NOT is_official);

-- WITH CHECK matters as much as USING: it stops a bin being turned into an
-- official one, and USING stops an official one being unlocked first.
DROP POLICY IF EXISTS "Any authenticated user can update bins" ON public.bins;
CREATE POLICY "Any authenticated user can update bins" ON public.bins
  FOR UPDATE TO authenticated
  USING (NOT is_official)
  WITH CHECK (NOT is_official AND source <> 'official');

-- ────────────────────────────────────────────────────────────────────────
-- Reports set the fill level
-- ────────────────────────────────────────────────────────────────────────

ALTER TABLE public.bin_reports DROP CONSTRAINT IF EXISTS bin_reports_status_check;
ALTER TABLE public.bin_reports ADD CONSTRAINT bin_reports_status_check
  CHECK (status IN ('full', 'half', 'damaged', 'clean'));

-- created_at is now set here too: it becomes the bin's fill_updated_at, so a
-- report dated in the future would keep a false level trusted for ever.
CREATE OR REPLACE FUNCTION public.set_bin_report_reported_by()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.reported_by := auth.uid();
  NEW.created_at := NOW();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_bin_report_to_bin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.bins
  SET current_status = CASE NEW.status
        WHEN 'clean' THEN NULL
        -- Half full says nothing about damage, so a damaged bin stays damaged.
        WHEN 'half' THEN CASE WHEN current_status = 'damaged' THEN 'damaged' END
        ELSE NEW.status
      END,
      fill_percent = CASE NEW.status
        WHEN 'clean' THEN 0
        WHEN 'half' THEN 50
        WHEN 'full' THEN 100
        ELSE fill_percent
      END,
      fill_updated_at = CASE WHEN NEW.status = 'damaged' THEN fill_updated_at ELSE NEW.created_at END,
      status_updated_at = NEW.created_at,
      status_reported_by = NEW.reported_by
  WHERE id = NEW.bin_id;

  IF NEW.status IN ('clean', 'half') THEN
    UPDATE public.bin_reports
    SET resolved = TRUE, resolved_at = NEW.created_at
    WHERE bin_id = NEW.bin_id
      AND resolved = FALSE
      AND id <> NEW.id
      AND (status = 'full' OR (status = 'damaged' AND NEW.status = 'clean'));
  END IF;

  RETURN NEW;
END;
$$;

-- Bins already reported full keep that meaning.
UPDATE public.bins
SET fill_percent = 100, fill_updated_at = status_updated_at
WHERE current_status = 'full' AND fill_percent IS NULL;

-- ────────────────────────────────────────────────────────────────────────
-- Deposits: "I threw N items here"
-- ────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.bin_deposits (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  bin_id TEXT NOT NULL REFERENCES public.bins(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  items INTEGER NOT NULL CHECK (items BETWEEN 1 AND 50),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bin_deposits_bin_id ON public.bin_deposits (bin_id);

ALTER TABLE public.bin_deposits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own bin_deposits" ON public.bin_deposits;
CREATE POLICY "Users can read their own bin_deposits" ON public.bin_deposits
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Authenticated users can insert bin_deposits" ON public.bin_deposits;
CREATE POLICY "Authenticated users can insert bin_deposits" ON public.bin_deposits
  FOR INSERT TO authenticated
  WITH CHECK (TRUE); -- user_id is forced by the trigger below

CREATE OR REPLACE FUNCTION public.set_bin_deposit_defaults()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.user_id := auth.uid();
  NEW.created_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_set_bin_deposit_defaults ON public.bin_deposits;
CREATE TRIGGER trigger_set_bin_deposit_defaults
  BEFORE INSERT ON public.bin_deposits
  FOR EACH ROW EXECUTE FUNCTION public.set_bin_deposit_defaults();

-- 0.9 L per item is LITERS_PER_BOTTLE in src/lib/binFill.ts; 50 L is its
-- DEFAULT_CAPACITY_LITERS. A bin nobody has reported on stays unknown:
-- a few bottles say nothing about what was already inside.
CREATE OR REPLACE FUNCTION public.apply_bin_deposit_to_bin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.bins
  SET fill_percent = LEAST(100, fill_percent + 100 * NEW.items * 0.9 / COALESCE(capacity_liters, 50))
  WHERE id = NEW.bin_id AND fill_percent IS NOT NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_apply_bin_deposit_to_bin ON public.bin_deposits;
CREATE TRIGGER trigger_apply_bin_deposit_to_bin
  AFTER INSERT ON public.bin_deposits
  FOR EACH ROW EXECUTE FUNCTION public.apply_bin_deposit_to_bin();

-- ────────────────────────────────────────────────────────────────────────
-- The classifier now knows nine kinds of waste
-- ────────────────────────────────────────────────────────────────────────

ALTER TABLE public.capture_records DROP CONSTRAINT IF EXISTS capture_records_category_check;
ALTER TABLE public.capture_records ADD CONSTRAINT capture_records_category_check
  CHECK (category IN ('cardboard', 'glass', 'metal', 'paper', 'plastic', 'trash', 'organic', 'textile', 'ewaste'));
