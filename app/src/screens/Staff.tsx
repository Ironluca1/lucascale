import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { asChannelId, friendlyError } from "../api";
import { useAuth } from "../auth";
import type { OpenRequest, Profile, SessionCountry } from "../types";
import { canModerate } from "../types";
import { Avatar, Badges, countriesForUser, displayName, formatWhen, personPath } from "../ui";

const fields =
	"id, username, nickname, avatar_url, is_verified, is_staff, is_ironluca, is_banned, last_seen_at, created_at";

export function Staff() {
	const { client, profile } = useAuth();
	const navigate = useNavigate();
	const [people, setPeople] = useState<Profile[]>([]);
	const [sessions, setSessions] = useState<SessionCountry[]>([]);
	const [requests, setRequests] = useState<OpenRequest[]>([]);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [pending, setPending] = useState("");
	const [busy, setBusy] = useState(false);

	async function reload() {
		if (!client) return;
		const [list, open, seen] = await Promise.all([
			client.from("profiles").select(fields).order("last_seen_at", { ascending: false }),
			client.rpc("staff_open_requests"),
			client.from("user_sessions").select("user_id, country, last_seen").order("last_seen", { ascending: false }),
		]);
		if (list.error) setError(friendlyError(list.error));
		else setPeople((list.data ?? []) as Profile[]);
		if (open.error) setError(friendlyError(open.error));
		else setRequests((open.data ?? []) as OpenRequest[]);
		if (seen.error) setError(friendlyError(seen.error));
		else setSessions((seen.data ?? []) as SessionCountry[]);
	}

	useEffect(() => {
		void reload();
		// reload identity is stable enough for the first paint and after actions.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [client]);

	if (!profile || !client) return null;
	if (!canModerate(profile)) return <Navigate to="/jobs" replace />;
	const supabase = client;

	const filtered = people.filter((person) => {
		const haystack =
			`${person.nickname ?? ""} ${person.username ?? ""} ${countriesForUser(sessions, person.id)}`.toLowerCase();
		return haystack.includes(query.trim().toLowerCase());
	});

	async function act(call: () => Promise<{ error: { message?: string } | null }>) {
		setBusy(true);
		setError("");
		const { error: actionError } = await call();
		setBusy(false);
		setPending("");
		if (actionError) {
			setError(friendlyError(actionError));
			return;
		}
		await reload();
	}

	async function message(username: string | null) {
		if (!username) return;
		const { data, error: dmError } = await supabase.rpc("open_dm", { p_username: username });
		const channelId = asChannelId(data);
		if (!channelId) {
			setError(friendlyError(dmError));
			return;
		}
		navigate(`/inbox/${channelId}`);
	}

	return (
		<section className="panel">
			<header className="panel-head">
				<div>
					<h1>Staff</h1>
					<p className="muted">Open requests are conversations waiting on a reply from Luca.</p>
				</div>
			</header>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			<h2>Open requests</h2>
			{requests.length === 0 ? <p className="empty">No open requests.</p> : null}
			<ul className="thread-list">
				{requests.map((request) => {
					const name = displayName(request.nickname, request.username);
					const profileHref = personPath(request.username);
					const countries = countriesForUser(sessions, request.user_id);
					return (
						<li key={request.channel_id}>
							<div className="thread-row">
								{profileHref ? (
									<Link className="person-link thread-avatar" to={profileHref} aria-label={name}>
										<Avatar name={name} url={request.avatar_url} />
									</Link>
								) : (
									<Avatar name={name} url={request.avatar_url} />
								)}
								<span className="thread-copy">
									<strong>
										{profileHref ? (
											<Link className="person-link" to={profileHref}>
												{name}
											</Link>
										) : (
											name
										)}
										<Badges profile={request} />
										{request.is_verified ? <em className="priority">Priority</em> : null}
									</strong>
									<Link className="thread-preview" to={`/inbox/${request.channel_id}`}>
										<small>
											{countries} · {request.last_body}
										</small>
									</Link>
								</span>
								<Link className="thread-when" to={`/inbox/${request.channel_id}`}>
									<time>{formatWhen(request.last_at)}</time>
								</Link>
							</div>
						</li>
					);
				})}
			</ul>

			<h2>Accounts</h2>
			<label className="sr-only" htmlFor="account-search">
				Search accounts
			</label>
			<input
				id="account-search"
				placeholder="Search name, username or country"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
			/>
			<ul className="account-list">
				{filtered.map((person) => {
					const locked = person.is_ironluca && !profile.is_ironluca;
					const self = person.id === profile.id;
					const countries = countriesForUser(sessions, person.id);
					return (
						<li key={person.id}>
							<div>
								<Link to={`/staff/${person.id}`}>
									<strong>
										{displayName(person.nickname, person.username)}
										<Badges profile={person} />
									</strong>
									<small>
										{person.username ? `@${person.username}` : "No username"} · {countries} ·{" "}
										{formatWhen(person.last_seen_at)}
										{person.is_banned ? " · Suspended" : ""}
									</small>
								</Link>
							</div>
							<div className="row-actions">
								{person.username ? (
									<button type="button" onClick={() => void message(person.username)} disabled={busy}>
										Message
									</button>
								) : null}
								{!locked && !self ? (
									<button
										type="button"
										disabled={busy}
										onClick={() =>
											void act(
												async () =>
													await supabase.rpc("set_verified", {
														p_user_id: person.id,
														p_value: !person.is_verified,
													}),
											)
										}
									>
										{person.is_verified ? "Remove verified" : "Verify"}
									</button>
								) : null}
								{profile.is_ironluca && !person.is_ironluca && !self ? (
									<button
										type="button"
										disabled={busy}
										onClick={() =>
											void act(
												async () =>
													await supabase.rpc("set_staff", {
														p_user_id: person.id,
														p_value: !person.is_staff,
													}),
											)
										}
									>
										{person.is_staff ? "Remove staff" : "Make staff"}
									</button>
								) : null}
								{!locked && !self && !person.is_ironluca ? (
									<button
										type="button"
										className="danger"
										disabled={busy}
										onClick={() => {
											const key = `ban:${person.id}`;
											if (pending !== key) {
												setPending(key);
												return;
											}
											void act(
												async () =>
													await supabase.rpc("set_banned", {
														p_user_id: person.id,
														p_value: !person.is_banned,
													}),
											);
										}}
									>
										{pending === `ban:${person.id}`
											? "Confirm"
											: person.is_banned
												? "Unban"
												: "Ban"}
									</button>
								) : null}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
