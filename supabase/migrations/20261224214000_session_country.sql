-- Record the Cloudflare country for each signed-in session.

alter table public.user_sessions
	add column if not exists country text;

do $$
begin
	if not exists (
		select 1
		from pg_constraint
		where conname = 'user_sessions_country_format'
			and conrelid = 'public.user_sessions'::regclass
	) then
		alter table public.user_sessions
			add constraint user_sessions_country_format check (
				country is null
				or country ~ '^[A-Z]{2}$'
			);
	end if;
end $$;

create or replace function public.staff_user_detail(p_user_id uuid)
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
		'email', (select u.email from auth.users u where u.id = p_user_id),
		'profile', to_jsonb(p),
		'extras', to_jsonb(e),
		'sessions', coalesce(
			(
				select jsonb_agg(
					jsonb_build_object(
						'ip', s.ip::text,
						'user_agent', s.user_agent,
						'device_label', s.device_label,
						'country', s.country,
						'first_seen', s.first_seen,
						'last_seen', s.last_seen
					)
					order by s.last_seen desc
				)
				from public.user_sessions s
				where s.user_id = p_user_id
			),
			'[]'::jsonb
		)
	)
	into result
	from public.profiles p
	left join public.profile_extras e on e.user_id = p.id
	where p.id = p_user_id;

	if result is null then
		raise exception 'not found' using errcode = 'P0001';
	end if;
	return result;
end;
$$;
