-- New Supabase projects may no longer expose new tables to the API roles, and
-- then every query fails with "permission denied" before the policies are even
-- looked at. This grants what the policies allow and nothing more.

GRANT SELECT ON public.bins, public.bin_reports, public.leaderboard_scores TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.bins TO authenticated;
GRANT INSERT ON public.bin_reports TO authenticated;
GRANT SELECT, INSERT ON public.bin_deposits, public.capture_records TO authenticated;
GRANT SELECT ON public.mission_claims TO authenticated;

-- This view reads auth.users with its owner's rights, and the app doesn't use it.
REVOKE ALL ON public.display_exp FROM PUBLIC, anon, authenticated;
