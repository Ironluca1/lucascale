import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { friendlyError } from "../api";
import { useAuth } from "../auth";
import type { ChatMessage, Profile } from "../types";
import { canReach } from "../types";
import { Avatar, Badges, displayName, formatWhen, personPath } from "../ui";

const profileFields =
	"id, username, nickname, avatar_url, is_verified, is_staff, is_ironluca, is_banned, last_seen_at, created_at";

export function Conversation({
	channelId,
	heading,
	hint,
}: {
	channelId: string;
	heading?: string;
	hint?: string;
}) {
	const { client, profile, session } = useAuth();
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [people, setPeople] = useState<Profile[]>([]);
	const [draft, setDraft] = useState("");
	const [error, setError] = useState("");
	const [sending, setSending] = useState(false);
	const [pendingDelete, setPendingDelete] = useState<string | null>(null);
	const scroller = useRef<HTMLDivElement>(null);
	const userId = session?.user.id;

	useEffect(() => {
		if (!client || !userId) return;
		let cancelled = false;

		const load = async () => {
			const { data: memberRows, error: memberError } = await client
				.from("channel_members")
				.select("user_id")
				.eq("channel_id", channelId);
			if (memberError || cancelled) return;
			const memberIds = (memberRows ?? []).map((row) => row.user_id as string);

			const { data: messageRows, error: messageError } = await client
				.from("messages")
				.select("id, channel_id, author_id, body, created_at")
				.eq("channel_id", channelId)
				.order("created_at", { ascending: false })
				.limit(200);
			if (messageError || cancelled) {
				if (!cancelled) setError(friendlyError(messageError));
				return;
			}
			const nextMessages = ((messageRows ?? []) as ChatMessage[]).slice().reverse();
			const authorIds = nextMessages.map((message) => message.author_id);
			const ids = [...new Set([...memberIds, ...authorIds])];
			let nextPeople: Profile[] = [];
			if (ids.length > 0) {
				const { data: profileRows } = await client.from("profiles").select(profileFields).in("id", ids);
				nextPeople = (profileRows ?? []) as Profile[];
			}
			if (cancelled) return;
			setPeople(nextPeople);
			setMessages(nextMessages);
			setError("");
			await client.from("channel_reads").upsert(
				{
					channel_id: channelId,
					user_id: userId,
					last_read_at: new Date().toISOString(),
				},
				{ onConflict: "channel_id,user_id" },
			);
		};

		void load();
		const channel = client
			.channel(`messages:${channelId}`)
			.on(
				"postgres_changes",
				{ event: "INSERT", schema: "public", table: "messages", filter: `channel_id=eq.${channelId}` },
				(payload) => {
					const row = payload.new as ChatMessage;
					setMessages((current) => (current.some((item) => item.id === row.id) ? current : [...current, row]));
					void client.from("channel_reads").upsert(
						{
							channel_id: channelId,
							user_id: userId,
							last_read_at: new Date().toISOString(),
						},
						{ onConflict: "channel_id,user_id" },
					);
				},
			)
			.on(
				"postgres_changes",
				{ event: "DELETE", schema: "public", table: "messages", filter: `channel_id=eq.${channelId}` },
				(payload) => {
					const id = (payload.old as { id?: string }).id;
					if (!id) return;
					setMessages((current) => current.filter((item) => item.id !== id));
				},
			)
			.subscribe();

		return () => {
			cancelled = true;
			void client.removeChannel(channel);
		};
	}, [channelId, client, userId]);

	useEffect(() => {
		const node = scroller.current;
		if (node) node.scrollTop = node.scrollHeight;
	}, [messages]);

	if (!profile || !client || !userId) return null;

	const others = people.filter((person) => person.id !== userId);
	const subject = profile.is_ironluca
		? (others.find((person) => !person.is_ironluca) ?? others[0])
		: (others.find((person) => person.is_ironluca) ?? others.find((person) => !person.is_staff) ?? others[0]);
	const title = heading ?? (subject ? displayName(subject.nickname, subject.username) : "Conversation");
	const subjectHref =
		subject && !heading
			? personPath(subject.username, { selfId: userId, personId: subject.id })
			: null;
	const known = new Map(people.map((person) => [person.id, person]));

	async function send(event: FormEvent) {
		event.preventDefault();
		const body = draft.trim();
		if (!body || !client) return;
		setSending(true);
		setError("");
		const { data, error: insertError } = await client
			.from("messages")
			.insert({ channel_id: channelId, author_id: userId, body })
			.select("id, channel_id, author_id, body, created_at")
			.single();
		setSending(false);
		if (insertError) {
			setError(friendlyError(insertError));
			return;
		}
		const row = data as ChatMessage;
		setMessages((current) => (current.some((item) => item.id === row.id) ? current : [...current, row]));
		setDraft("");
	}

	async function remove(messageId: string) {
		if (!client) return;
		setError("");
		const { error: deleteError } = await client.from("messages").delete().eq("id", messageId);
		if (deleteError) {
			setError(friendlyError(deleteError));
			return;
		}
		setPendingDelete(null);
		setMessages((current) => current.filter((item) => item.id !== messageId));
	}

	return (
		<section className="thread">
			<header className="thread-head">
				<div>
					{canReach(profile) ? (
						<Link className="back" to="/inbox">
							Inbox
						</Link>
					) : null}
					<h1>
						{subjectHref ? (
							<Link className="person-link" to={subjectHref}>
								{title}
							</Link>
						) : (
							title
						)}
						{subject && !heading ? <Badges profile={subject} /> : null}
					</h1>
					{hint ? <p className="muted">{hint}</p> : null}
				</div>
			</header>
			<div className="transcript" ref={scroller}>
				{messages.length === 0 ? <p className="empty">No messages yet.</p> : null}
				{messages.map((message) => {
					const author = known.get(message.author_id);
					const mine = message.author_id === userId;
					const name = author ? displayName(author.nickname, author.username) : "Member";
					const href = author
						? personPath(author.username, { selfId: userId, personId: author.id })
						: null;
					return (
						<article key={message.id} className={mine ? "bubble mine" : "bubble"}>
							{href ? (
								<Link className="person-link" to={href} aria-label={name}>
									<Avatar name={name} url={author?.avatar_url} size={32} />
								</Link>
							) : (
								<Avatar name={name} url={author?.avatar_url} size={32} />
							)}
							<div>
								<p className="bubble-name">
									{href ? (
										<Link className="person-link" to={href}>
											{name}
										</Link>
									) : (
										name
									)}
									{author ? <Badges profile={author} /> : null}
									<span className="muted">{formatWhen(message.created_at)}</span>
									{mine && pendingDelete !== message.id ? (
										<button
											type="button"
											className="bubble-delete"
											onClick={() => setPendingDelete(message.id)}
										>
											Delete
										</button>
									) : null}
									{mine && pendingDelete === message.id ? (
										<span className="bubble-confirm">
											Delete this message?
											<button type="button" onClick={() => void remove(message.id)}>
												Delete
											</button>
											<button type="button" onClick={() => setPendingDelete(null)}>
												Keep
											</button>
										</span>
									) : null}
								</p>
								<p className="bubble-body">{message.body}</p>
							</div>
						</article>
					);
				})}
			</div>
			<form className="composer" onSubmit={(event) => void send(event)}>
				<label className="sr-only" htmlFor="draft">
					Message
				</label>
				<textarea
					id="draft"
					value={draft}
					maxLength={2000}
					rows={2}
					placeholder="Write a message"
					onChange={(event) => setDraft(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							event.currentTarget.form?.requestSubmit();
						}
					}}
				/>
				<button type="submit" className="send" disabled={sending || draft.trim().length === 0}>
					Send
				</button>
			</form>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
		</section>
	);
}
