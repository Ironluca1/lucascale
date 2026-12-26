-- Gate who may use the LucaScale desktop shell / working heartbeat.

alter table public.profiles
	add column if not exists desktop_app_access boolean not null default false;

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

update public.profiles p
set desktop_app_access = true
from auth.users u
where u.id = p.id
	and lower(u.email) in (
		'compagnoneluca20@gmail.com',
		'gleggmire.berkoli@gmail.com'
	);
