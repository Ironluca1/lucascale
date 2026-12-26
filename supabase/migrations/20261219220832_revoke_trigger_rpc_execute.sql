-- Trigger functions stay on the tables. They are not part of the client API.

revoke all on function public.guard_profile() from public, anon, authenticated;
revoke all on function public.guard_extras() from public, anon, authenticated;
revoke all on function public.guard_message() from public, anon, authenticated;
revoke all on function public.sync_general_membership() from public, anon, authenticated;
