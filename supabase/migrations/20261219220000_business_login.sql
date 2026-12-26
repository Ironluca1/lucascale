-- LucaScale business accounts, direct messages, community chat, and staff-only sessions.

create schema if not exists private;

revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.profiles (
	id uuid primary key references auth.users (id) on delete cascade,
	username text,
	nickname text,
	avatar_url text,
	is_staff boolean not null default false,
	is_verified boolean not null default false,
	is_ironluca boolean not null default false,
	is_banned boolean not null default false,
	last_seen_at timestamptz,
	created_at timestamptz not null default now(),
	constraint profiles_username_format check (
		username is null or username ~ '^[a-z0-9_]{3,20}$'
	),
	constraint profiles_nickname_length check (
		nickname is null or char_length(nickname) between 1 and 40
	),
	constraint profiles_avatar_url_length check (
		avatar_url is null or (
			char_length(avatar_url) <= 500 and avatar_url ~ '^https://'
		)
	)
);

create unique index profiles_username_key on public.profiles (username) where username is not null;
create unique index profiles_one_ironluca on public.profiles ((true)) where is_ironluca;

create table public.profile_extras (
	user_id uuid primary key references public.profiles (id) on delete cascade,
	instagram text,
	tiktok text,
	x_handle text,
	website text,
	yearly_revenue numeric(14, 2),
	constraint profile_extras_instagram_length check (instagram is null or char_length(instagram) <= 80),
	constraint profile_extras_tiktok_length check (tiktok is null or char_length(tiktok) <= 80),
	constraint profile_extras_x_length check (x_handle is null or char_length(x_handle) <= 80),
	constraint profile_extras_website_length check (website is null or char_length(website) <= 200),
	constraint profile_extras_revenue_nonnegative check (yearly_revenue is null or yearly_revenue >= 0)
);

create table public.channels (
	id uuid primary key default gen_random_uuid(),
	kind text not null,
	dm_key text,
	created_at timestamptz not null default now(),
	constraint channels_kind_check check (kind in ('dm', 'general')),
	constraint channels_dm_key_key unique (dm_key)
);

create unique index channels_one_general on public.channels (kind) where kind = 'general';

create table public.channel_members (
	channel_id uuid not null references public.channels (id) on delete cascade,
	user_id uuid not null references public.profiles (id) on delete cascade,
	created_at timestamptz not null default now(),
	primary key (channel_id, user_id)
);

create index channel_members_user_idx on public.channel_members (user_id);

create table public.messages (
	id uuid primary key default gen_random_uuid(),
	channel_id uuid not null references public.channels (id) on delete cascade,
	author_id uuid not null references public.profiles (id) on delete cascade,
	body text not null,
	created_at timestamptz not null default now(),
	constraint messages_body_length check (char_length(body) between 1 and 2000)
);

create index messages_channel_created_idx on public.messages (channel_id, created_at desc);
create index messages_author_created_idx on public.messages (author_id, created_at desc);

create table public.channel_reads (
	channel_id uuid not null references public.channels (id) on delete cascade,
	user_id uuid not null references public.profiles (id) on delete cascade,
	last_read_at timestamptz not null default now(),
	primary key (channel_id, user_id)
);

create table public.user_sessions (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null references public.profiles (id) on delete cascade,
	ip inet not null,
	user_agent text not null,
	device_label text not null,
	first_seen timestamptz not null default now(),
	last_seen timestamptz not null default now(),
	constraint user_sessions_agent_length check (char_length(user_agent) between 1 and 512),
	constraint user_sessions_label_length check (char_length(device_label) between 1 and 80),
	constraint user_sessions_identity_key unique (user_id, ip, user_agent)
);

create index user_sessions_user_seen_idx on public.user_sessions (user_id, last_seen desc);

insert into public.channels (id, kind)
values ('00000000-0000-4000-8000-000000000001', 'general');

-- Role lookups. security definer so policies on profiles do not recurse.
-- private is not a Data API schema; authenticated can execute these only from policies.

create or replace function private.caller_banned()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select coalesce(
		(
			select p.is_banned
			from public.profiles p
			where p.id = (select auth.uid())
		),
		false
	);
$$;

create or replace function private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.profiles p
		where p.id = (select auth.uid())
			and p.is_ironluca
			and not p.is_banned
	);
$$;

create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.profiles p
		where p.id = (select auth.uid())
			and (p.is_staff or p.is_ironluca)
			and not p.is_banned
	);
$$;

create or replace function private.can_browse()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.profiles p
		where p.id = (select auth.uid())
			and not p.is_banned
			and (p.is_verified or p.is_staff or p.is_ironluca)
	);
$$;

create or replace function private.is_channel_member(p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.channel_members m
		where m.channel_id = p_channel
			and m.user_id = (select auth.uid())
	);
$$;

create or replace function private.channel_has_ironluca(p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.channel_members m
		join public.profiles p on p.id = m.user_id
		where m.channel_id = p_channel
			and p.is_ironluca
	);
$$;

create or replace function private.can_read_channel(p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select
		(select auth.uid()) is not null
		and not private.caller_banned()
		and (
			private.is_owner()
			or private.is_channel_member(p_channel)
			or (
				private.is_staff()
				and (
					private.channel_has_ironluca(p_channel)
					or exists (
						select 1
						from public.channels c
						where c.id = p_channel
							and c.kind = 'general'
					)
				)
			)
		);
$$;

create or replace function private.shares_channel(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select exists (
		select 1
		from public.channel_members mine
		join public.channel_members theirs on theirs.channel_id = mine.channel_id
		where mine.user_id = (select auth.uid())
			and theirs.user_id = p_user
	);
$$;

create or replace function private.can_post(p_channel uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
	select
		(select auth.uid()) is not null
		and not private.caller_banned()
		and (
			private.is_owner()
			or private.is_channel_member(p_channel)
			or (
				private.is_staff()
				and private.channel_has_ironluca(p_channel)
			)
		);
$$;

revoke all on function private.caller_banned() from public;
revoke all on function private.is_owner() from public;
revoke all on function private.is_staff() from public;
revoke all on function private.can_browse() from public;
revoke all on function private.is_channel_member(uuid) from public;
revoke all on function private.channel_has_ironluca(uuid) from public;
revoke all on function private.can_read_channel(uuid) from public;
revoke all on function private.shares_channel(uuid) from public;
revoke all on function private.can_post(uuid) from public;

grant execute on function private.caller_banned() to authenticated;
grant execute on function private.is_owner() to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.can_browse() to authenticated;
grant execute on function private.is_channel_member(uuid) to authenticated;
grant execute on function private.channel_has_ironluca(uuid) to authenticated;
grant execute on function private.can_read_channel(uuid) to authenticated;
grant execute on function private.shares_channel(uuid) to authenticated;
grant execute on function private.can_post(uuid) to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
	insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
	insert into public.profile_extras (user_id) values (new.id) on conflict (user_id) do nothing;
	return new;
end;
$$;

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

create or replace function public.guard_extras()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
	if current_user in ('authenticated', 'anon') then
		if new.user_id is distinct from old.user_id then
			raise exception 'forbidden' using errcode = '42501';
		end if;
	end if;
	new.instagram := nullif(trim(new.instagram), '');
	new.tiktok := nullif(trim(new.tiktok), '');
	new.x_handle := nullif(trim(new.x_handle), '');
	new.website := nullif(trim(new.website), '');
	return new;
end;
$$;

create or replace function public.guard_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	recent integer;
begin
	if new.author_id is distinct from (select auth.uid()) then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	if not private.can_post(new.channel_id) then
		raise exception 'not allowed' using errcode = '42501';
	end if;
	new.body := trim(new.body);
	if char_length(new.body) < 1 or char_length(new.body) > 2000 then
		raise exception 'invalid message' using errcode = '22023';
	end if;
	select count(*)
	into recent
	from public.messages m
	where m.author_id = new.author_id
		and m.created_at > now() - interval '1 minute';
	if recent >= 20 then
		raise exception 'slow down' using errcode = 'P0001';
	end if;
	return new;
end;
$$;

create or replace function public.sync_general_membership()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
	general_id uuid := '00000000-0000-4000-8000-000000000001';
	allowed boolean;
begin
	if tg_op = 'UPDATE'
		and new.is_verified is not distinct from old.is_verified
		and new.is_staff is not distinct from old.is_staff
		and new.is_ironluca is not distinct from old.is_ironluca
		and new.is_banned is not distinct from old.is_banned
	then
		return new;
	end if;

	allowed := (new.is_verified or new.is_staff or new.is_ironluca) and not new.is_banned;
	if allowed then
		insert into public.channel_members (channel_id, user_id)
		values (general_id, new.id)
		on conflict (channel_id, user_id) do nothing;
	else
		delete from public.channel_members
		where channel_id = general_id
			and user_id = new.id;
	end if;
	return new;
end;
$$;

create trigger profiles_guard
before update on public.profiles
for each row execute function public.guard_profile();

create trigger profiles_sync_general
after insert or update on public.profiles
for each row execute function public.sync_general_membership();

create trigger extras_guard
before update on public.profile_extras
for each row execute function public.guard_extras();

create trigger messages_guard
before insert on public.messages
for each row execute function public.guard_message();

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to supabase_auth_admin;

revoke all on function public.guard_profile() from public, anon;
grant execute on function public.guard_profile() to authenticated, service_role;

revoke all on function public.guard_extras() from public, anon;
grant execute on function public.guard_extras() to authenticated, service_role;

revoke all on function public.guard_message() from public, anon;
grant execute on function public.guard_message() to authenticated, service_role;

revoke all on function public.sync_general_membership() from public, anon;
grant execute on function public.sync_general_membership() to authenticated, service_role;

create or replace function public.claim_username(p_username text, p_nickname text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	uid uuid := (select auth.uid());
	cleaned text := lower(trim(p_username));
	nick text := trim(p_nickname);
	updated uuid;
begin
	if uid is null then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	if private.caller_banned() then
		raise exception 'banned' using errcode = '42501';
	end if;
	if cleaned !~ '^[a-z0-9_]{3,20}$' then
		raise exception 'invalid username' using errcode = '22023';
	end if;
	if cleaned = 'ironluca' then
		raise exception 'username taken' using errcode = 'P0001';
	end if;
	if nick is null or char_length(nick) < 1 or char_length(nick) > 40 then
		raise exception 'invalid nickname' using errcode = '22023';
	end if;

	begin
		update public.profiles
		set username = cleaned, nickname = nick
		where id = uid
			and username is null
		returning id into updated;
	exception
		when unique_violation then
			raise exception 'username taken' using errcode = 'P0001';
	end;

	if updated is null then
		raise exception 'username already set' using errcode = 'P0001';
	end if;
end;
$$;

create or replace function public.open_dm(p_username text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
	uid uuid := (select auth.uid());
	me public.profiles;
	target public.profiles;
	allowed boolean;
	v_key text;
	v_channel uuid;
begin
	if uid is null then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	select * into me from public.profiles where id = uid;
	if me.id is null or me.username is null then
		raise exception 'username required' using errcode = 'P0001';
	end if;
	if me.is_banned then
		raise exception 'banned' using errcode = '42501';
	end if;

	select * into target
	from public.profiles
	where username = lower(trim(p_username));

	if target.id is null or target.is_banned then
		raise exception 'not found' using errcode = 'P0001';
	end if;
	if target.id = uid then
		raise exception 'not allowed' using errcode = '42501';
	end if;

	allowed := me.is_ironluca or me.is_staff or me.is_verified or target.is_ironluca;
	if not allowed then
		raise exception 'not allowed' using errcode = '42501';
	end if;

	v_key := least(uid::text, target.id::text) || ':' || greatest(uid::text, target.id::text);

	insert into public.channels (kind, dm_key)
	values ('dm', v_key)
	on conflict (dm_key) do nothing;

	select c.id into v_channel from public.channels c where c.dm_key = v_key;

	insert into public.channel_members (channel_id, user_id)
	values (v_channel, uid), (v_channel, target.id)
	on conflict (channel_id, user_id) do nothing;

	return v_channel;
end;
$$;

create or replace function public.set_verified(p_user_id uuid, p_value boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	target public.profiles;
begin
	if not private.is_staff() then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	select * into target from public.profiles where id = p_user_id;
	if target.id is null then
		raise exception 'not found' using errcode = 'P0001';
	end if;
	if target.is_ironluca and not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	update public.profiles set is_verified = p_value where id = p_user_id;
end;
$$;

create or replace function public.set_staff(p_user_id uuid, p_value boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	target public.profiles;
begin
	if not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	if p_user_id = (select auth.uid()) then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	select * into target from public.profiles where id = p_user_id;
	if target.id is null or target.is_ironluca then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	update public.profiles set is_staff = p_value where id = p_user_id;
end;
$$;

create or replace function public.set_banned(p_user_id uuid, p_value boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
	target public.profiles;
begin
	if not private.is_staff() then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	if p_user_id = (select auth.uid()) then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	select * into target from public.profiles where id = p_user_id;
	if target.id is null or target.is_ironluca then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	if target.is_staff and not private.is_owner() then
		raise exception 'forbidden' using errcode = '42501';
	end if;
	update public.profiles set is_banned = p_value where id = p_user_id;
end;
$$;

create or replace function public.my_inbox()
returns table (
	channel_id uuid,
	other_user_id uuid,
	other_username text,
	other_nickname text,
	other_avatar_url text,
	other_is_verified boolean,
	other_is_staff boolean,
	other_is_ironluca boolean,
	last_body text,
	last_author_id uuid,
	last_at timestamptz,
	unread boolean
)
language sql
stable
security definer
set search_path = ''
as $$
	select
		c.id,
		other.id,
		other.username,
		other.nickname,
		other.avatar_url,
		other.is_verified,
		other.is_staff,
		other.is_ironluca,
		lm.body,
		lm.author_id,
		lm.created_at,
		(
			lm.created_at is not null
			and lm.author_id is distinct from (select auth.uid())
			and lm.created_at > coalesce(cr.last_read_at, '-infinity'::timestamptz)
		)
	from public.channels c
	join public.channel_members mine
		on mine.channel_id = c.id
		and mine.user_id = (select auth.uid())
	left join lateral (
		select m.user_id
		from public.channel_members m
		join public.profiles p on p.id = m.user_id
		where m.channel_id = c.id
			and m.user_id <> (select auth.uid())
		order by p.is_ironluca asc, m.user_id
		limit 1
	) om on true
	left join public.profiles other on other.id = om.user_id
	left join lateral (
		select msg.body, msg.author_id, msg.created_at
		from public.messages msg
		where msg.channel_id = c.id
		order by msg.created_at desc
		limit 1
	) lm on true
	left join public.channel_reads cr
		on cr.channel_id = c.id
		and cr.user_id = (select auth.uid())
	where c.kind = 'dm'
		and (select auth.uid()) is not null
		and not private.caller_banned();
$$;

create or replace function public.staff_open_requests()
returns table (
	channel_id uuid,
	user_id uuid,
	username text,
	nickname text,
	avatar_url text,
	is_verified boolean,
	is_staff boolean,
	is_ironluca boolean,
	last_body text,
	last_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
	owner uuid;
begin
	if (select auth.uid()) is null or not private.is_staff() then
		raise exception 'forbidden' using errcode = '42501';
	end if;

	select p.id into owner from public.profiles p where p.is_ironluca limit 1;
	if owner is null then
		return;
	end if;

	return query
	select
		c.id,
		customer.id,
		customer.username,
		customer.nickname,
		customer.avatar_url,
		customer.is_verified,
		customer.is_staff,
		customer.is_ironluca,
		lm.body,
		lm.created_at
	from public.channels c
	join public.channel_members owner_member
		on owner_member.channel_id = c.id
		and owner_member.user_id = owner
	join lateral (
		select m.user_id
		from public.channel_members m
		where m.channel_id = c.id
			and m.user_id <> owner
		limit 1
	) cm on true
	join public.profiles customer on customer.id = cm.user_id
	join lateral (
		select msg.body, msg.author_id, msg.created_at
		from public.messages msg
		where msg.channel_id = c.id
		order by msg.created_at desc
		limit 1
	) lm on true
	where c.kind = 'dm'
		and lm.author_id = customer.id
	order by customer.is_verified desc, lm.created_at desc;
end;
$$;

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

revoke all on function public.claim_username(text, text) from public, anon, authenticated;
revoke all on function public.open_dm(text) from public, anon, authenticated;
revoke all on function public.set_verified(uuid, boolean) from public, anon, authenticated;
revoke all on function public.set_staff(uuid, boolean) from public, anon, authenticated;
revoke all on function public.set_banned(uuid, boolean) from public, anon, authenticated;
revoke all on function public.my_inbox() from public, anon, authenticated;
revoke all on function public.staff_open_requests() from public, anon, authenticated;
revoke all on function public.staff_user_detail(uuid) from public, anon, authenticated;

grant execute on function public.claim_username(text, text) to authenticated;
grant execute on function public.open_dm(text) to authenticated;
grant execute on function public.set_verified(uuid, boolean) to authenticated;
grant execute on function public.set_staff(uuid, boolean) to authenticated;
grant execute on function public.set_banned(uuid, boolean) to authenticated;
grant execute on function public.my_inbox() to authenticated;
grant execute on function public.staff_open_requests() to authenticated;
grant execute on function public.staff_user_detail(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.profile_extras enable row level security;
alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;
alter table public.channel_reads enable row level security;
alter table public.user_sessions enable row level security;

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.profile_extras from anon, authenticated;
revoke all on table public.channels from anon, authenticated;
revoke all on table public.channel_members from anon, authenticated;
revoke all on table public.messages from anon, authenticated;
revoke all on table public.channel_reads from anon, authenticated;
revoke all on table public.user_sessions from anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (nickname, avatar_url) on table public.profiles to authenticated;
grant select, update on table public.profile_extras to authenticated;
grant select on table public.channels to authenticated;
grant select on table public.channel_members to authenticated;
grant select, insert, delete on table public.messages to authenticated;
grant select, insert, update on table public.channel_reads to authenticated;
grant select on table public.user_sessions to authenticated;

grant select, insert, update, delete on table public.profiles to service_role;
grant select, insert, update, delete on table public.profile_extras to service_role;
grant select, insert, update, delete on table public.channels to service_role;
grant select, insert, update, delete on table public.channel_members to service_role;
grant select, insert, update, delete on table public.messages to service_role;
grant select, insert, update, delete on table public.channel_reads to service_role;
grant select, insert, update, delete on table public.user_sessions to service_role;

create policy profiles_select on public.profiles
for select to authenticated
using (
	(select private.can_browse())
	or id = (select auth.uid())
	or is_ironluca
	or (select private.shares_channel(id))
);

create policy profiles_update on public.profiles
for update to authenticated
using (id = (select auth.uid()) and not (select private.caller_banned()))
with check (id = (select auth.uid()) and not (select private.caller_banned()));

create policy extras_select on public.profile_extras
for select to authenticated
using (
	user_id = (select auth.uid())
	or (select private.can_browse())
);

create policy extras_update on public.profile_extras
for update to authenticated
using (user_id = (select auth.uid()) and not (select private.caller_banned()))
with check (user_id = (select auth.uid()) and not (select private.caller_banned()));

create policy channels_select on public.channels
for select to authenticated
using ((select private.can_read_channel(id)));

create policy channel_members_select on public.channel_members
for select to authenticated
using ((select private.can_read_channel(channel_id)));

create policy messages_select on public.messages
for select to authenticated
using ((select private.can_read_channel(channel_id)));

create policy messages_insert on public.messages
for insert to authenticated
with check (
	author_id = (select auth.uid())
	and (select private.can_post(channel_id))
);

create policy messages_delete on public.messages
for delete to authenticated
using (
	(select private.can_read_channel(channel_id))
	and (
		author_id = (select auth.uid())
		or (select private.is_staff())
	)
);

create policy channel_reads_select on public.channel_reads
for select to authenticated
using (user_id = (select auth.uid()));

create policy channel_reads_insert on public.channel_reads
for insert to authenticated
with check (
	user_id = (select auth.uid())
	and (select private.can_read_channel(channel_id))
	and not (select private.caller_banned())
);

create policy channel_reads_update on public.channel_reads
for update to authenticated
using (user_id = (select auth.uid()))
with check (
	user_id = (select auth.uid())
	and not (select private.caller_banned())
);

create policy sessions_select on public.user_sessions
for select to authenticated
using ((select private.is_staff()));

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = excluded.public;

do $$
begin
	if exists (
		select 1
		from information_schema.columns
		where table_schema = 'storage'
			and table_name = 'buckets'
			and column_name = 'file_size_limit'
	) then
		update storage.buckets set file_size_limit = 2097152 where id = 'avatars';
	end if;
	if exists (
		select 1
		from information_schema.columns
		where table_schema = 'storage'
			and table_name = 'buckets'
			and column_name = 'allowed_mime_types'
	) then
		update storage.buckets
		set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
		where id = 'avatars';
	end if;
end $$;

create policy lucascale_avatars_insert on storage.objects
for insert to authenticated
with check (
	bucket_id = 'avatars'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy lucascale_avatars_update on storage.objects
for update to authenticated
using (
	bucket_id = 'avatars'
	and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
	bucket_id = 'avatars'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy lucascale_avatars_select on storage.objects
for select to authenticated
using (
	bucket_id = 'avatars'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy lucascale_avatars_delete on storage.objects
for delete to authenticated
using (
	bucket_id = 'avatars'
	and (storage.foldername(name))[1] = (select auth.uid())::text
);

do $$
begin
	if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
		if not exists (
			select 1
			from pg_publication_rel pr
			join pg_publication p on p.oid = pr.prpubid
			join pg_class c on c.oid = pr.prrelid
			join pg_namespace n on n.oid = c.relnamespace
			where p.pubname = 'supabase_realtime'
				and n.nspname = 'public'
				and c.relname = 'messages'
		) then
			alter publication supabase_realtime add table public.messages;
		end if;
	end if;
end $$;
