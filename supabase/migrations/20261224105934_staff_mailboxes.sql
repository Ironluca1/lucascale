-- Personal @lucascale.xyz mailboxes assigned to one staff account.

create table public.staff_mailboxes (
	local_part text primary key,
	user_id uuid not null references public.profiles (id) on delete cascade,
	created_at timestamptz not null default now(),
	constraint staff_mailboxes_local_part_format check (
		local_part ~ '^[a-z][a-z0-9._-]{0,62}$'
		and local_part <> 'jobs'
	)
);

create index staff_mailboxes_user_idx on public.staff_mailboxes (user_id);

alter table public.staff_mailboxes enable row level security;

revoke all on table public.staff_mailboxes from anon, authenticated;
grant select on table public.staff_mailboxes to authenticated;
grant select, insert, update, delete on table public.staff_mailboxes to service_role;

create policy staff_mailboxes_select_own on public.staff_mailboxes
for select to authenticated
using (
	user_id = (select auth.uid())
	and (select private.is_staff())
);

create or replace function public.assign_staff_mailbox(p_user_id uuid, p_local_part text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
	local text;
	target public.profiles;
begin
	if not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	local := lower(btrim(coalesce(p_local_part, '')));
	if local !~ '^[a-z][a-z0-9._-]{0,62}$' or local = 'jobs' then
		raise exception 'invalid mailbox' using errcode = 'P0001';
	end if;

	select * into target from public.profiles where id = p_user_id;
	if target.id is null then
		raise exception 'not found' using errcode = 'P0001';
	end if;
	if target.is_banned or not (target.is_staff or target.is_ironluca) then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	if exists (
		select 1 from public.staff_mailboxes m where m.local_part = local
	) then
		raise exception 'mailbox taken' using errcode = 'P0001';
	end if;

	insert into public.staff_mailboxes (local_part, user_id)
	values (local, p_user_id);

	return local;
end;
$$;

create or replace function public.remove_staff_mailbox(p_local_part text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	local text;
	removed text;
begin
	if not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	local := lower(btrim(coalesce(p_local_part, '')));
	delete from public.staff_mailboxes
	where local_part = local
	returning local_part into removed;

	if removed is null then
		raise exception 'not found' using errcode = 'P0001';
	end if;
end;
$$;

create or replace function public.staff_user_mailboxes(p_user_id uuid)
returns table (local_part text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
	if not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	return query
	select m.local_part
	from public.staff_mailboxes m
	where m.user_id = p_user_id
	order by m.local_part;
end;
$$;

revoke all on function public.assign_staff_mailbox(uuid, text) from public, anon, authenticated;
revoke all on function public.remove_staff_mailbox(text) from public, anon, authenticated;
revoke all on function public.staff_user_mailboxes(uuid) from public, anon, authenticated;

grant execute on function public.assign_staff_mailbox(uuid, text) to authenticated;
grant execute on function public.remove_staff_mailbox(text) to authenticated;
grant execute on function public.staff_user_mailboxes(uuid) to authenticated;
