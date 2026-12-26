begin;
select plan(38);

select ok(
	not has_table_privilege('anon', 'public.profiles', 'select'),
	'anon cannot read profiles'
);
select ok(
	not has_table_privilege('anon', 'public.user_sessions', 'insert'),
	'anon cannot insert sessions'
);
select ok(
	not has_table_privilege('authenticated', 'public.user_sessions', 'insert'),
	'authenticated cannot insert sessions'
);
select ok(
	not has_table_privilege('authenticated', 'public.user_sessions', 'update'),
	'authenticated cannot update sessions'
);
select ok(
	has_table_privilege('authenticated', 'public.user_sessions', 'select'),
	'authenticated can select sessions, row access stays in RLS'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'username', 'update'),
	'authenticated cannot update username'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'is_staff', 'update'),
	'authenticated cannot update is_staff'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'is_verified', 'update'),
	'authenticated cannot update is_verified'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'is_ironluca', 'update'),
	'authenticated cannot update is_ironluca'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'is_banned', 'update'),
	'authenticated cannot update is_banned'
);
select ok(
	has_column_privilege('authenticated', 'public.profiles', 'nickname', 'update'),
	'authenticated can update nickname'
);
select ok(
	not has_function_privilege('anon', 'public.claim_username(text, text)', 'execute'),
	'anon cannot claim a username'
);
select ok(
	not has_function_privilege('anon', 'public.set_staff(uuid, boolean)', 'execute'),
	'anon cannot call set_staff'
);
select ok(
	has_function_privilege('authenticated', 'public.set_staff(uuid, boolean)', 'execute'),
	'authenticated can call set_staff, the function checks is_ironluca'
);
select ok(
	has_function_privilege('authenticated', 'public.open_dm(text)', 'execute'),
	'authenticated can call open_dm'
);
select ok(
	not has_function_privilege('anon', 'public.staff_user_detail(uuid)', 'execute'),
	'anon cannot call staff_user_detail'
);
select ok(
	not has_table_privilege('anon', 'public.staff_mailboxes', 'select'),
	'anon cannot read staff mailboxes'
);
select ok(
	not has_table_privilege('authenticated', 'public.staff_mailboxes', 'select'),
	'authenticated cannot select staff mailboxes'
);
select ok(
	not has_table_privilege('authenticated', 'public.staff_mailboxes', 'insert'),
	'authenticated cannot insert staff mailboxes'
);
select ok(
	not has_function_privilege('anon', 'public.assign_staff_mailbox(uuid, text)', 'execute'),
	'anon cannot assign a staff mailbox'
);
select ok(
	not has_function_privilege('authenticated', 'public.assign_staff_mailbox(uuid, text)', 'execute'),
	'authenticated cannot assign a staff mailbox'
);
select ok(
	not has_function_privilege('authenticated', 'public.staff_user_mailboxes(uuid)', 'execute'),
	'authenticated cannot list staff mailboxes'
);
select ok(
	not has_table_privilege('anon', 'public.discord_links', 'select'),
	'anon cannot read discord links'
);
select ok(
	not has_table_privilege('authenticated', 'public.discord_links', 'select'),
	'authenticated cannot read discord links directly'
);
select ok(
	not has_table_privilege('anon', 'public.discord_connect_tokens', 'select'),
	'anon cannot read discord connect tokens'
);
select ok(
	not has_table_privilege('authenticated', 'public.discord_connect_tokens', 'select'),
	'authenticated cannot read discord connect tokens'
);
select ok(
	not has_function_privilege('anon', 'public.my_discord_link()', 'execute'),
	'anon cannot read its discord link'
);
select ok(
	has_function_privilege('authenticated', 'public.my_discord_link()', 'execute'),
	'authenticated can read its own discord link'
);
select ok(
	not has_function_privilege('anon', 'public.staff_user_discord(uuid)', 'execute'),
	'anon cannot read staff discord links'
);
select ok(
	has_function_privilege('authenticated', 'public.staff_user_discord(uuid)', 'execute'),
	'authenticated can call staff_user_discord, the function checks staff'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'discord_user_id', 'select'),
	'authenticated cannot select profile discord id'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'discord_username', 'select'),
	'authenticated cannot select profile discord username'
);
select ok(
	not has_column_privilege('authenticated', 'public.profiles', 'discord_user_id', 'update'),
	'authenticated cannot update profile discord id'
);
select ok(
	has_column_privilege('authenticated', 'public.profiles', 'username', 'select'),
	'authenticated can still select profile username'
);
select ok(
	not has_table_privilege('anon', 'public.job_applications', 'select'),
	'anon cannot read job applications'
);
select ok(
	not has_table_privilege('authenticated', 'public.job_applications', 'select'),
	'authenticated cannot read job applications directly'
);
select ok(
	not has_table_privilege('anon', 'public.job_application_files', 'select'),
	'anon cannot read job application files'
);
select ok(
	not has_table_privilege('authenticated', 'public.job_application_files', 'select'),
	'authenticated cannot read job application files'
);

select * from finish();
rollback;
