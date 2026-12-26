-- Discord account links and one-time connect tokens for the jobs channel flow.

create table public.discord_links (
	user_id uuid primary key references public.profiles (id) on delete cascade,
	discord_user_id text not null,
	discord_username text not null,
	linked_at timestamptz not null default now(),
	constraint discord_links_discord_user_id_key unique (discord_user_id),
	constraint discord_links_discord_user_id_format check (discord_user_id ~ '^[0-9]{17,20}$'),
	constraint discord_links_discord_username_length check (
		char_length(discord_username) between 1 and 32
	)
);

create table public.discord_connect_tokens (
	token_hash text primary key,
	discord_user_id text not null,
	discord_username text not null,
	expires_at timestamptz not null,
	created_at timestamptz not null default now(),
	consumed_at timestamptz,
	constraint discord_connect_tokens_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
	constraint discord_connect_tokens_discord_user_id_format check (discord_user_id ~ '^[0-9]{17,20}$'),
	constraint discord_connect_tokens_discord_username_length check (
		char_length(discord_username) between 1 and 32
	)
);

create index discord_connect_tokens_expires_idx
	on public.discord_connect_tokens (expires_at);

create index discord_connect_tokens_user_idx
	on public.discord_connect_tokens (discord_user_id, created_at desc);

alter table public.discord_links enable row level security;
alter table public.discord_connect_tokens enable row level security;

revoke all on table public.discord_links from anon, authenticated;
revoke all on table public.discord_connect_tokens from anon, authenticated;
grant select, insert, update, delete on table public.discord_links to service_role;
grant select, insert, update, delete on table public.discord_connect_tokens to service_role;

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
		'discord_username', l.discord_username,
		'linked_at', l.linked_at
	)
	into result
	from public.discord_links l
	where l.user_id = (select auth.uid());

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
		'discord_user_id', l.discord_user_id,
		'discord_username', l.discord_username,
		'linked_at', l.linked_at
	)
	into result
	from public.discord_links l
	where l.user_id = p_user_id;

	return result;
end;
$$;

revoke all on function public.my_discord_link() from public, anon, authenticated;
revoke all on function public.staff_user_discord(uuid) from public, anon, authenticated;

grant execute on function public.my_discord_link() to authenticated;
grant execute on function public.staff_user_discord(uuid) to authenticated;
