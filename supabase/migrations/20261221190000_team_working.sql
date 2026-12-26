-- Public team roster + desktop "working" presence.

alter table public.profiles
	add column if not exists working_at timestamptz,
	add column if not exists show_on_team boolean not null default false,
	add column if not exists team_sort integer;

create index if not exists profiles_team_roster_idx
	on public.profiles (team_sort)
	where show_on_team;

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

-- Wire known team emails once their auth users exist.
-- Bottin should already exist; Träbing is a no-op until first signup.
update public.profiles p
set
	nickname = 'Luca Bottin',
	show_on_team = true,
	team_sort = 1
from auth.users u
where u.id = p.id
	and lower(u.email) = 'compagnoneluca20@gmail.com';

update public.profiles p
set
	nickname = 'Luca Träbing',
	is_staff = true,
	show_on_team = true,
	team_sort = 2
from auth.users u
where u.id = p.id
	and lower(u.email) = 'gleggmire.berkoli@gmail.com'
	and not p.is_ironluca;
