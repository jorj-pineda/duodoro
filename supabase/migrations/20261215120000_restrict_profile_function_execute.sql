-- Least privilege for the username/profile-creation functions.
--
-- Supabase's default privileges gave PUBLIC, anon, authenticated and
-- service_role EXECUTE on these SECURITY DEFINER functions when they were
-- created, so anonymous callers could reach all three through PostgREST.
--
-- claim_username: the signed-in client calls it from DuoTimer.
-- generate_discriminator: only called by claim_username and handle_new_user,
--   which run as its owner, so no API role needs to call it.
-- handle_new_user: the on_auth_user_created trigger function. PostgreSQL checks
--   EXECUTE when a trigger is created, not when it fires, so Auth signups keep
--   working with no role holding EXECUTE.

REVOKE ALL ON FUNCTION public.claim_username(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_username(text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.generate_discriminator(text)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.handle_new_user()
  FROM PUBLIC, anon, authenticated, service_role;
