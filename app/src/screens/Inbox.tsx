import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { asChannelId, friendlyError } from "../api";
import { useAuth } from "../auth";
import type { InboxRow, Profile } from "../types";
import { canReach } from "../types";
import { Avatar, Badges, displayName, formatWhen, personPath, sortPeople } from "../ui";

const fields =
	"id, username, nickname, avatar_url, is_verified, is_staff, is_ironluca, is_banned, last_seen_at, created_at";

function ThreadList({ rows, owner }: { rows: InboxRow[]; owner: boolean }) {
	if (rows.length === 0) return null;
	return (
		<ul className="thread-list">
			{rows.map((row) => {
				const name = displayName(row.other_nickname, row.other_username);
				const priority = owner && row.other_is_verified;
				const needsReply = owner && row.last_author_id != null && row.last_author_id === row.other_user_id;
				const profileHref = personPath(row.other_username);
				const rowClass = [
					"thread-row",
					needsReply ? "waiting" : "",
					priority ? "priority-row" : "",
					row.unread ? "is-unread" : "",
				]
					.filter(Boolean)
					.join(" ");
				return (
					<li key={row.channel_id}>
						<div className={rowClass}>
							{profileHref ? (
								<Link className="person-link thread-avatar" to={profileHref} aria-label={name}>
									<Avatar name={name} url={row.other_avatar_url} />
								</Link>
							) : (
								<Avatar name={name} url={row.other_avatar_url} />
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
									<Badges
										profile={{
											is_verified: Boolean(row.other_is_verified),
											is_staff: Boolean(row.other_is_staff),
											is_ironluca: Boolean(row.other_is_ironluca),
										}}
									/>
									{priority ? <em className="priority">Priority</em> : null}
									{row.unread ? <i className="unread" aria-label="Unread" /> : null}
								</strong>
								<Link className="thread-preview" to={`/inbox/${row.channel_id}`}>
									<small>{row.last_body || "No messages yet"}</small>
								</Link>
							</span>
							<Link className="thread-when" to={`/inbox/${row.channel_id}`}>
								<time>{formatWhen(row.last_at)}</time>
							</Link>
						</div>
					</li>
				);
			})}
		</ul>
	);
}

function sortInbox(rows: InboxRow[], me: Profile): InboxRow[] {
	return [...rows].sort((a, b) => {
		const rank = (row: InboxRow) => {
			if (me.is_ironluca) return row.other_is_verified ? 0 : 1;
			return row.other_is_ironluca ? 0 : 1;
		};
		const byRank = rank(a) - rank(b);
		if (byRank !== 0) return byRank;
		return new Date(b.last_at ?? 0).getTime() - new Date(a.last_at ?? 0).getTime();
	});
}

export function Inbox() {
	const { client, profile } = useAuth();
	const navigate = useNavigate();
	const [rows, setRows] = useState<InboxRow[]>([]);
	const [people, setPeople] = useState<Profile[]>([]);
	const [openPicker, setOpenPicker] = useState(false);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [opening, setOpening] = useState(false);

	useEffect(() => {
		if (!client || !profile) return;
		if (!canReach(profile)) {
			let cancelled = false;
			setOpening(true);
			void client.rpc("open_dm", { p_username: "ironluca" }).then(({ data, error: dmError }) => {
				if (cancelled) return;
				const channelId = asChannelId(data);
				if (!channelId) {
					setOpening(false);
					setError(friendlyError(dmError) || "That account isn't available.");
					return;
				}
				navigate(`/inbox/${channelId}`, { replace: true });
			});
			return () => {
				cancelled = true;
			};
		}

		let cancelled = false;
		const load = async () => {
			const { data, error: inboxError } = await client.rpc("my_inbox");
			if (cancelled) return;
			if (inboxError) {
				setError(friendlyError(inboxError));
				return;
			}
			setRows(sortInbox((data ?? []) as InboxRow[], profile));
		};
		void load();
		const channel = client
			.channel("inbox-live")
			.on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, () => {
				void load();
			})
			.subscribe();
		return () => {
			cancelled = true;
			void client.removeChannel(channel);
		};
	}, [client, navigate, profile]);

	useEffect(() => {
		if (!openPicker || !client || !profile) return;
		void client
			.from("profiles")
			.select(fields)
			.not("username", "is", null)
			.then(({ data }) => {
				const list = ((data ?? []) as Profile[]).filter(
					(person) => person.id !== profile.id && !person.is_banned && person.username,
				);
				setPeople(sortPeople(list));
			});
	}, [client, openPicker, profile]);

	if (!profile || !client) return null;
	if (!canReach(profile)) {
		return (
			<section className="panel">
				<h1>Inbox</h1>
				{opening ? <p className="muted">Opening your conversation…</p> : null}
				{error ? (
					<p className="form-error" role="alert">
						{error}
					</p>
				) : null}
			</section>
		);
	}

	const filtered = people.filter((person) => {
		const haystack = `${person.nickname ?? ""} ${person.username ?? ""}`.toLowerCase();
		return haystack.includes(query.trim().toLowerCase());
	});
	const waiting = profile.is_ironluca
		? rows.filter((row) => row.last_author_id && row.last_author_id !== profile.id)
		: [];
	const answered = profile.is_ironluca
		? rows.filter((row) => !row.last_author_id || row.last_author_id === profile.id)
		: rows;

	async function start(username: string) {
		setError("");
		const { data, error: dmError } = await client!.rpc("open_dm", { p_username: username });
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
					<h1>Inbox</h1>
					<p className="muted">
						{profile.is_ironluca
							? waiting.length > 0
								? `${waiting.length} waiting on you. Verified businesses come first.`
								: rows.length > 0
									? "You're caught up. Verified businesses stay at the top."
									: "Verified businesses stay at the top."
							: "Luca stays pinned when you start a new message."}
					</p>
				</div>
				<button type="button" className="send" onClick={() => setOpenPicker((value) => !value)}>
					New message
				</button>
			</header>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			{openPicker ? (
				<div className="picker">
					<label className="sr-only" htmlFor="people-search">
						Search people
					</label>
					<input
						id="people-search"
						placeholder="Search people"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<ul className="people">
						{filtered.map((person) => (
							<li key={person.id}>
								<button type="button" onClick={() => void start(person.username!)}>
									<Avatar name={displayName(person.nickname, person.username)} url={person.avatar_url} />
									<span>
										<strong>
											{displayName(person.nickname, person.username)}
											<Badges profile={person} />
										</strong>
										<small>@{person.username}</small>
									</span>
									{person.is_ironluca ? <em>Pinned</em> : null}
								</button>
							</li>
						))}
					</ul>
				</div>
			) : null}
			{rows.length === 0 ? <p className="empty">No conversations yet.</p> : null}
			{profile.is_ironluca && waiting.length > 0 ? <h2 className="inbox-section">Waiting on you</h2> : null}
			<ThreadList rows={profile.is_ironluca ? waiting : answered} owner={profile.is_ironluca} />
			{profile.is_ironluca && answered.length > 0 ? (
				<>
					{waiting.length > 0 ? <h2 className="inbox-section">Answered</h2> : null}
					<ThreadList rows={answered} owner />
				</>
			) : null}
		</section>
	);
}
