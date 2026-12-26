import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { asChannelId, friendlyError } from "../api";
import { useAuth } from "../auth";
import type { StaffDetail as Detail } from "../types";
import { canModerate } from "../types";
import { Avatar, Badges, displayName, formatCountries, formatCountry, formatMoney, formatWhen } from "../ui";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function StaffDetail() {
	const { userId = "" } = useParams();
	const { client, profile } = useAuth();
	const navigate = useNavigate();
	const [detail, setDetail] = useState<Detail | null>(null);
	const [discordName, setDiscordName] = useState<string | null>(null);
	const [discordId, setDiscordId] = useState<string | null>(null);
	const [error, setError] = useState("");

	useEffect(() => {
		if (!client || !UUID.test(userId)) return;
		void client.rpc("staff_user_detail", { p_user_id: userId }).then(({ data, error: detailError }) => {
			if (detailError) {
				setError(friendlyError(detailError));
				return;
			}
			setDetail(data as Detail);
		});
		void client.rpc("staff_user_discord", { p_user_id: userId }).then(({ data }) => {
			const row = data as { discord_user_id?: string; discord_username?: string } | null;
			setDiscordName(row?.discord_username ?? null);
			setDiscordId(row?.discord_user_id ?? null);
		});
	}, [client, userId]);

	if (!profile || !client) return null;
	if (!canModerate(profile)) return <Navigate to="/jobs" replace />;
	if (!UUID.test(userId)) {
		return (
			<section className="panel">
				<p className="form-error">That account isn't available.</p>
			</section>
		);
	}

	const person = detail?.profile;
	const countries = formatCountries((detail?.sessions ?? []).map((item) => item.country));

	async function message() {
		if (!person?.username) return;
		const { data, error: dmError } = await client!.rpc("open_dm", { p_username: person.username });
		const channelId = asChannelId(data);
		if (!channelId) {
			setError(friendlyError(dmError));
			return;
		}
		navigate(`/inbox/${channelId}`);
	}

	return (
		<section className="panel narrow">
			<Link className="back" to="/staff">
				Staff
			</Link>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			{!detail || !person ? (
				<p className="muted">Loading account…</p>
			) : (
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
							<p className="muted">{person.username ? `@${person.username}` : "No username"}</p>
							<p className="muted">
								Last online {formatWhen(person.last_seen_at)} · {countries}
							</p>
						</div>
					</header>
					{person.username ? (
						<button type="button" className="send" onClick={() => void message()}>
							Message
						</button>
					) : null}
					<dl className="facts">
						<div>
							<dt>Email</dt>
							<dd>{detail.email || "—"}</dd>
						</div>
						<div>
							<dt>Countries</dt>
							<dd>{countries}</dd>
						</div>
						<div>
							<dt>Discord</dt>
							<dd>{discordName || "Not connected"}</dd>
						</div>
						<div>
							<dt>Discord ID</dt>
							<dd>{discordId || "—"}</dd>
						</div>
						<div>
							<dt>Website</dt>
							<dd>{detail.extras?.website || "—"}</dd>
						</div>
						<div>
							<dt>Yearly revenue</dt>
							<dd>{formatMoney(detail.extras?.yearly_revenue)}</dd>
						</div>
					</dl>
					<h2>Devices</h2>
					{detail.sessions.length === 0 ? <p className="empty">No sessions yet.</p> : null}
					<ul className="sessions">
						{detail.sessions.map((item) => (
							<li key={`${item.ip}-${item.user_agent}-${item.last_seen}`}>
								<strong>
									{item.device_label} · {formatCountry(item.country)}
								</strong>
								<code>{item.ip}</code>
								<span>
									First seen {formatWhen(item.first_seen)} · Last seen {formatWhen(item.last_seen)}
								</span>
								<small>{item.user_agent}</small>
							</li>
						))}
					</ul>
				</>
			)}
		</section>
	);
}
