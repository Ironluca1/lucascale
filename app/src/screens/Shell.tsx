import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth";
import { canModerate, canReach, type InboxRow } from "../types";
import { displayName } from "../ui";

export function Shell() {
	const { client, profile, signOut } = useAuth();
	const [waiting, setWaiting] = useState(0);
	const [confirmSignOut, setConfirmSignOut] = useState(false);

	useEffect(() => {
		if (!client) return;
		let stopped = false;
		const ping = async () => {
			const { data } = await client.auth.getSession();
			const token = data.session?.access_token;
			if (!token || stopped) return;
			await fetch("/api/presence", {
				method: "POST",
				headers: { authorization: `Bearer ${token}` },
			});
		};
		void ping();
		const timer = window.setInterval(() => void ping(), 60_000);
		return () => {
			stopped = true;
			window.clearInterval(timer);
		};
	}, [client]);

	useEffect(() => {
		if (!client || !profile?.is_ironluca) return;
		let cancelled = false;
		const load = async () => {
			const { data } = await client.rpc("my_inbox");
			if (cancelled) return;
			const rows = (data ?? []) as InboxRow[];
			setWaiting(rows.filter((row) => row.last_author_id && row.last_author_id !== profile.id).length);
		};
		void load();
		const channel = client
			.channel("inbox-count")
			.on("postgres_changes", { event: "*", schema: "public", table: "messages" }, () => {
				void load();
			})
			.subscribe();
		return () => {
			cancelled = true;
			void client.removeChannel(channel);
		};
	}, [client, profile?.id, profile?.is_ironluca]);

	useEffect(() => {
		const dark = document.documentElement.dataset.theme === "dark";
		for (const button of document.querySelectorAll<HTMLButtonElement>(".app .theme-switch")) {
			button.setAttribute("aria-checked", String(dark));
			button.title = dark ? "Switch to light mode" : "Switch to dark mode";
			button.hidden = false;
		}
	}, []);

	if (!profile) return null;
	const reach = canReach(profile);
	const moderate = canModerate(profile);

	return (
		<div className="app">
			<a className="skip" href="#content">
				Skip to content
			</a>
			<aside className="rail">
				<div className="rail-top">
					<a className="rail-brand" href="/">
						<img src="/logo.png" alt="" width="36" height="36" />
						<span>LucaScale</span>
					</a>
					<button
						className="theme-switch"
						type="button"
						role="switch"
						aria-label="Dark mode"
						aria-checked="false"
						title="Switch to dark mode"
					>
						<svg className="moon" viewBox="0 0 24 24" aria-hidden="true">
							<path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z" />
						</svg>
						<svg className="sun" viewBox="0 0 24 24" aria-hidden="true">
							<circle cx="12" cy="12" r="4" />
							<path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" />
						</svg>
					</button>
				</div>
				<nav className="rail-nav" aria-label="Business">
					<NavLink to="/jobs">Jobs</NavLink>
					{moderate ? (
						<>
							<NavLink to="/inbox">
								Inbox
								{profile.is_ironluca && waiting > 0 ? <span className="nav-count">{waiting}</span> : null}
							</NavLink>
							{reach ? <NavLink to="/community">Community</NavLink> : null}
							<NavLink to="/profile">Profile</NavLink>
							{profile.is_ironluca ? <NavLink to="/emails">Emails</NavLink> : null}
							<NavLink to="/staff">Staff</NavLink>
						</>
					) : null}
				</nav>
				<div className="rail-user">
					<p>{displayName(profile.nickname, profile.username)}</p>
					{profile.username ? <p className="muted">@{profile.username}</p> : null}
					{confirmSignOut ? (
						<div className="signout-confirm">
							<p>Sure you want to sign out?</p>
							<span>
								<button type="button" className="text-button" onClick={() => void signOut()}>
									Sign out
								</button>
								<button type="button" className="text-button" onClick={() => setConfirmSignOut(false)}>
									Stay
								</button>
							</span>
						</div>
					) : (
						<button type="button" className="text-button" onClick={() => setConfirmSignOut(true)}>
							Sign out
						</button>
					)}
				</div>
			</aside>
			<main id="content" className="stage">
				<Outlet />
			</main>
		</div>
	);
}
