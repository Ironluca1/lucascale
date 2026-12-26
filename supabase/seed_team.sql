-- Re-runnable after Luca Träbing signs up at /business.
-- Safe to run multiple times.

update public.profiles p
set
	nickname = 'Luca Bottin',
	show_on_team = true,
	team_sort = 1,
	desktop_app_access = true
from auth.users u
where u.id = p.id
	and lower(u.email) = 'compagnoneluca20@gmail.com';

update public.profiles p
set
	nickname = 'Luca Träbing',
	is_staff = true,
	show_on_team = true,
	team_sort = 2,
	desktop_app_access = true
from auth.users u
where u.id = p.id
	and lower(u.email) = 'gleggmire.berkoli@gmail.com'
	and not coalesce(p.is_ironluca, false);

-- Quick check:
-- select p.nickname, p.show_on_team, p.team_sort, p.is_staff, u.email
-- from public.profiles p
-- join auth.users u on u.id = p.id
-- where p.show_on_team
-- order by p.team_sort;
