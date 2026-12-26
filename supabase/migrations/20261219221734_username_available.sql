-- Returns whether a signup username can be claimed. Boolean only.

create or replace function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select
		lower(trim(p_username)) ~ '^[a-z0-9_]{3,20}$'
		and lower(trim(p_username)) <> 'ironluca'
		and not exists (
			select 1
			from public.profiles
			where username = lower(trim(p_username))
		);
$$;

revoke all on function public.username_available(text) from public, anon, authenticated;
grant execute on function public.username_available(text) to anon, authenticated;
