import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { asChannelId, friendlyError } from "../api";
import { useAuth } from "../auth";
import type { Extras, Profile } from "../types";
import { canReach } from "../types";
import { Avatar, Badges, displayName, formatMoney, formatWhen } from "../ui";

const fields =
	"id, username, nickname, avatar_url, is_verified, is_staff, is_ironluca, is_banned, last_seen_at, created_at";

export function Person() {
	const { username = "" } = useParams();
	const handle = username.trim().toLowerCase();
	const { client, profile } = useAuth();
	const navigate = useNavigate();
	const [person, setPerson] = useState<Profile | null>(null);
	const [extras, setExtras] = useState<Extras | null>(null);
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(true);
	const [messaging, setMessaging] = useState(false);

	useEffect(() => {
		if (!client || !profile || !handle) return;
		let cancelled = false;
		setLoading(true);
		setError("");
		void client
			.from("profiles")
			.select(fields)
			.eq("username", handle)
			.maybeSingle()
			.then(async ({ data, error: loadError }) => {
				if (cancelled) return;
				if (loadError) {
					setError(friendlyError(loadError));
					setPerson(null);
					setExtras(null);
					setLoading(false);
					return;
				}
				const row = data as Profile | null;
				if (!row || row.is_banned) {
					setPerson(null);
					setExtras(null);
					setLoading(false);
					return;
				}
				setPerson(row);
				if (canReach(profile) || row.id === profile.id) {
					const { data: extraRow } = await client
						.from("profile_extras")
						.select("user_id, website, yearly_revenue")
						.eq("user_id", row.id)
						.maybeSingle();
					if (!cancelled) setExtras((extraRow as Extras | null) ?? null);
				} else {
					setExtras(null);
				}
				setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [client, handle, profile]);

	if (!profile || !client) return null;
	if (profile.username && handle === profile.username) {
		return <Navigate to="/profile" replace />;
	}

	async function message() {
		if (!person?.username) return;
		setMessaging(true);
		setError("");
		const { data, error: dmError } = await client!.rpc("open_dm", { p_username: person.username });
		setMessaging(false);
		const channelId = asChannelId(data);
		if (!channelId) {
			setError(friendlyError(dmError));
			return;
		}
		navigate(`/inbox/${channelId}`);
	}

	const showSocials = Boolean(extras) && canReach(profile);
	const canMessage =
		Boolean(person?.username) &&
		!person?.is_banned &&
		(canReach(profile) || person?.is_ironluca);

	return (
		<section className="panel narrow">
			<Link className="back" to="/inbox">
				Back
			</Link>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			{loading ? <p className="muted">Loading profile…</p> : null}
			{!loading && !person ? (
				<p className="empty">That account isn't available.</p>
			) : null}
			{person ? (
				<>
					<header className="person-head">
						<Avatar
							name={displayName(person.nickname, person.username)}
							url={person.avatar_url}
							size={72}
						/>
						<div>
							<h1>
								{displayName(person.nickname, person.username)}
								<Badges profile={person} />
							</h1>
							<p className="muted">@{person.username}</p>
							<p className="muted">Last online {formatWhen(person.last_seen_at)}</p>
						</div>
					</header>
					{canMessage ? (
						<button
							type="button"
							className="send"
							disabled={messaging}
							onClick={() => void message()}
						>
							Message
						</button>
					) : null}
					{showSocials ? (
						<dl className="facts">
							<div>
								<dt>Website</dt>
								<dd>
									{extras?.website ? (
										<a href={websiteHref(extras.website)} target="_blank" rel="noreferrer">
											{extras.website}
										</a>
									) : (
										"—"
									)}
								</dd>
							</div>
							<div>
								<dt>Yearly revenue</dt>
								<dd>{formatMoney(extras?.yearly_revenue)}</dd>
							</div>
						</dl>
					) : null}
				</>
			) : null}
		</section>
	);
}

function websiteHref(value: string) {
	const trimmed = value.trim();
	if (/^https?:\/\//i.test(trimmed)) return trimmed;
	return `https://${trimmed}`;
}
