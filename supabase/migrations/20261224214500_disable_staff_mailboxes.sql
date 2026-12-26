-- In-app staff mailboxes are gone; keep the table, close the assignment RPCs.

revoke all on function public.assign_staff_mailbox(uuid, text) from public, anon, authenticated;
revoke all on function public.remove_staff_mailbox(text) from public, anon, authenticated;
revoke all on function public.staff_user_mailboxes(uuid) from public, anon, authenticated;
revoke select on table public.staff_mailboxes from authenticated;
drop policy if exists staff_mailboxes_select_own on public.staff_mailboxes;
