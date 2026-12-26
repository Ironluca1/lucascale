-- Delete events need the full row so a channel filter can match them.
alter table public.messages replica identity full;
