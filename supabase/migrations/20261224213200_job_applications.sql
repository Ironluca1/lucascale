-- In-app job applications. Records live in Postgres; CVs live in a private Storage bucket.
-- Clients cannot read or write these tables. The Worker uses the service role.

create table public.job_applications (
	id uuid primary key default gen_random_uuid(),
	user_id uuid not null references public.profiles (id) on delete cascade,
	job_slug text not null,
	job_title text not null,
	full_name text not null,
	email text not null,
	phone text not null default '',
	links text not null,
	cover_letter text not null,
	username text not null,
	discord_user_id text not null,
	discord_username text not null,
	posted boolean not null default false,
	created_at timestamptz not null default now(),
	constraint job_applications_user_job_key unique (user_id, job_slug),
	constraint job_applications_job_slug_format check (
		job_slug in (
			'design',
			'video-editing',
			'community-management',
			'web-design',
			'development'
		)
	),
	constraint job_applications_full_name_length check (char_length(full_name) between 1 and 80),
	constraint job_applications_email_length check (char_length(email) between 1 and 320),
	constraint job_applications_phone_length check (char_length(phone) <= 40),
	constraint job_applications_links_length check (char_length(links) between 1 and 500),
	constraint job_applications_cover_letter_length check (char_length(cover_letter) between 1 and 3500),
	constraint job_applications_username_length check (char_length(username) between 3 and 20),
	constraint job_applications_discord_user_id_format check (discord_user_id ~ '^[0-9]{17,20}$'),
	constraint job_applications_discord_username_length check (
		char_length(discord_username) between 1 and 32
	)
);

create index job_applications_user_id_created_at_idx
	on public.job_applications (user_id, created_at desc);

create table public.job_application_files (
	application_id uuid not null references public.job_applications (id) on delete cascade,
	file_index integer not null,
	filename text not null,
	mime_type text not null,
	size_bytes integer not null,
	kind text not null,
	storage_path text not null,
	primary key (application_id, file_index),
	constraint job_application_files_index_range check (file_index between 0 and 2),
	constraint job_application_files_filename_length check (char_length(filename) between 1 and 180),
	constraint job_application_files_size_range check (size_bytes between 1 and 8388608),
	constraint job_application_files_kind check (kind in ('cv', 'extra')),
	constraint job_application_files_storage_path_length check (char_length(storage_path) between 1 and 400)
);

alter table public.job_applications enable row level security;
alter table public.job_application_files enable row level security;

revoke all on table public.job_applications from anon, authenticated;
revoke all on table public.job_application_files from anon, authenticated;
grant select, insert, update, delete on table public.job_applications to service_role;
grant select, insert, update, delete on table public.job_application_files to service_role;

insert into storage.buckets (id, name, public)
values ('job-applications', 'job-applications', false)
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
		update storage.buckets set file_size_limit = 8388608 where id = 'job-applications';
	end if;
	if exists (
		select 1
		from information_schema.columns
		where table_schema = 'storage'
			and table_name = 'buckets'
			and column_name = 'allowed_mime_types'
	) then
		update storage.buckets
		set allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg']
		where id = 'job-applications';
	end if;
end $$;
