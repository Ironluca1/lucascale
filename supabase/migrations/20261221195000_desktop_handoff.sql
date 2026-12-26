-- Short-lived codes so desktop login does not rely on URL hash fragments.

create table public.desktop_handoffs (
	code text primary key,
	access_token text not null,
	refresh_token text not null,
	expires_at bigint,
	created_at timestamptz not null default now(),
	consumed_at timestamptz,
	constraint desktop_handoffs_code_format check (code ~ '^[A-Z0-9]{6}$'),
	constraint desktop_handoffs_access_length check (char_length(access_token) between 20 and 8192),
	constraint desktop_handoffs_refresh_length check (char_length(refresh_token) between 20 and 8192)
);

create index desktop_handoffs_created_idx on public.desktop_handoffs (created_at desc);

alter table public.desktop_handoffs enable row level security;

revoke all on table public.desktop_handoffs from anon, authenticated;
grant select, insert, update, delete on table public.desktop_handoffs to service_role;
