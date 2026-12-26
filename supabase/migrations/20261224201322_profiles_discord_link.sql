-- Copy the linked Discord account onto the profile row.

alter table public.profiles
	add column if not exists discord_user_id text,
	add column if not exists discord_username text;

do $$
begin
	if not exists (
		select 1
		from pg_constraint
		where conname = 'profiles_discord_user_id_format'
			and conrelid = 'public.profiles'::regclass
	) then
		alter table public.profiles
			add constraint profiles_discord_user_id_format check (
				discord_user_id is null or discord_user_id ~ '^[0-9]{17,20}$'
			);
	end if;

	if not exists (
		select 1
		from pg_constraint
		where conname = 'profiles_discord_username_length'
			and conrelid = 'public.profiles'::regclass
	) then
		alter table public.profiles
			add constraint profiles_discord_username_length check (
				discord_username is null
				or char_length(discord_username) between 1 and 32
			);
	end if;

	if not exists (
		select 1
		from pg_constraint
		where conname = 'profiles_discord_pair'
			and conrelid = 'public.profiles'::regclass
	) then
		alter table public.profiles
			add constraint profiles_discord_pair check (
				(discord_user_id is null) = (discord_username is null)
			);
	end if;
end $$;

create unique index if not exists profiles_discord_user_id_key
	on public.profiles (discord_user_id)
	where discord_user_id is not null;

update public.profiles p
set
	discord_user_id = l.discord_user_id,
	discord_username = l.discord_username
from public.discord_links l
where l.user_id = p.id
	and (
		p.discord_user_id is distinct from l.discord_user_id
		or p.discord_username is distinct from l.discord_username
	);

create or replace function public.sync_profile_discord()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if tg_op = 'DELETE' then
		update public.profiles
		set discord_user_id = null, discord_username = null
		where id = old.user_id;
		return old;
	end if;

	if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
		update public.profiles
		set discord_user_id = null, discord_username = null
		where id = old.user_id;
	end if;

	update public.profiles
	set
		discord_user_id = new.discord_user_id,
		discord_username = new.discord_username
	where id = new.user_id;

	return new;
end;
$$;

drop trigger if exists discord_links_sync_profile on public.discord_links;
create trigger discord_links_sync_profile
after insert or update or delete on public.discord_links
for each row execute function public.sync_profile_discord();

revoke all on function public.sync_profile_discord() from public, anon, authenticated;
grant execute on function public.sync_profile_discord() to service_role;

create or replace function public.guard_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if current_user in ('authenticated', 'anon') then
		if new.id is distinct from old.id
			or new.username is distinct from old.username
			or new.is_staff is distinct from old.is_staff
			or new.is_verified is distinct from old.is_verified
			or new.is_ironluca is distinct from old.is_ironluca
			or new.is_banned is distinct from old.is_banned
			or new.last_seen_at is distinct from old.last_seen_at
			or new.working_at is distinct from old.working_at
			or new.show_on_team is distinct from old.show_on_team
			or new.team_sort is distinct from old.team_sort
			or new.desktop_app_access is distinct from old.desktop_app_access
			or new.discord_user_id is distinct from old.discord_user_id
			or new.discord_username is distinct from old.discord_username
			or new.created_at is distinct from old.created_at
		then
			raise exception 'forbidden' using errcode = '42501';
		end if;
		if new.nickname is not null then
			new.nickname := trim(new.nickname);
			if char_length(new.nickname) < 1 or char_length(new.nickname) > 40 then
				raise exception 'invalid nickname' using errcode = '22023';
			end if;
		end if;
		if new.avatar_url is not null and new.avatar_url !~ '^https://' then
			raise exception 'invalid avatar' using errcode = '22023';
		end if;
	end if;
	return new;
end;
$$;

-- Profiles stay readable, but Discord ID and username are not part of that shared row.
revoke select on table public.profiles from authenticated;
grant select (
	id,
	username,
	nickname,
	avatar_url,
	is_staff,
	is_verified,
	is_ironluca,
	is_banned,
	last_seen_at,
	created_at,
	working_at,
	show_on_team,
	team_sort,
	desktop_app_access
) on table public.profiles to authenticated;

create or replace function public.my_discord_link()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	result jsonb;
begin
	if (select auth.uid()) is null then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	select jsonb_build_object(
		'discord_user_id', p.discord_user_id,
		'discord_username', p.discord_username
	)
	into result
	from public.profiles p
	where p.id = (select auth.uid())
		and p.discord_user_id is not null;

	return result;
end;
$$;

create or replace function public.staff_user_discord(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	result jsonb;
begin
	if (select auth.uid()) is null or not private.is_staff() then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	select jsonb_build_object(
		'discord_user_id', p.discord_user_id,
		'discord_username', p.discord_username
	)
	into result
	from public.profiles p
	where p.id = p_user_id
		and p.discord_user_id is not null;

	return result;
end;
$$;
