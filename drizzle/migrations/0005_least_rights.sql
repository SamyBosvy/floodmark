-- The hosted database gives visitors and signed-in users every right on new tables by default, and leaves the rest to the
-- access policies. Writing goes through the server, so nobody needs those rights: people may only change their own language.
-- Without this, a signed-in person could change their own name or workspace.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
grant update (locale) on public.profiles to authenticated;
revoke all on public.allowed_emails, public.user_roles, public.profiles from anon;
