import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { hasDiscordConnectToken } from "../discord-connect";
import { takeJobsReturnPath } from "../return-path";
import { friendlyError } from "../api";
import { useAuth } from "../auth";
import {
	cleanUsername,
	clearPending,
	pendingFromMetadata,
	readPending,
	savePending,
	USERNAME,
	usernameStatusText,
	useUsernameAvailability,
} from "../signup";
import { AuthFrame } from "../ui";

export function Welcome() {
	const { client, session, refreshProfile } = useAuth();
	const navigate = useNavigate();
	const location = useLocation();
	const stored = readPending() ?? pendingFromMetadata(session?.user.user_metadata);
	const [username, setUsername] = useState(stored?.username ?? "");
	const [nickname, setNickname] = useState(stored?.nickname ?? "");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const availability = useUsernameAvailability(client, username, true);
	const statusText = usernameStatusText(availability);

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!client) return;
		const cleaned = cleanUsername(username);
		const nick = nickname.trim();
		if (!USERNAME.test(cleaned) || availability !== "available") {
			setError(
				availability === "taken"
					? "That username isn't available."
					: "Use 3–20 letters, numbers, or underscores.",
			);
			return;
		}
		if (nick.length < 1 || nick.length > 40) {
			setError("Nickname needs 1–40 characters.");
			return;
		}
		setBusy(true);
		setError("");
		savePending({ username: cleaned, nickname: nick });
		const { error: claimError } = await client.rpc("claim_username", {
			p_username: cleaned,
			p_nickname: nick,
		});
		if (claimError) {
			setBusy(false);
			setError(friendlyError(claimError));
			return;
		}
		clearPending();
		await refreshProfile();
		const next = takeJobsReturnPath(location.search);
		if (next) {
			window.location.replace(next);
			return;
		}
		navigate(hasDiscordConnectToken() ? "/connect" : "/jobs", { replace: true });
	}

	return (
		<AuthFrame>
			<section className="gate-card" aria-labelledby="welcome-title">
				<img className="gate-mark" src="/logo.png" alt="" width="40" height="40" />
				<h1 id="welcome-title">Your account</h1>
				<p className="gate-switch">Choose the name people will see in messages.</p>
				<form onSubmit={(event) => void submit(event)}>
					<label htmlFor="username">Username</label>
					<input
						id="username"
						value={username}
						onChange={(event) => setUsername(event.target.value.toLowerCase())}
						autoCapitalize="none"
						autoCorrect="off"
						spellCheck={false}
						maxLength={20}
						required
					/>
					<p
						className={`field-status ${
							availability === "available"
								? "ok"
								: availability === "taken" || availability === "invalid" || availability === "error"
									? "bad"
									: "wait"
						}`}
						role="status"
					>
						{statusText || "3–20 letters, numbers, or underscores. You can't change this later."}
					</p>
					<label htmlFor="nickname">Nickname</label>
					<input
						id="nickname"
						value={nickname}
						onChange={(event) => setNickname(event.target.value)}
						maxLength={40}
						required
					/>
					{error ? (
						<p className="form-error" role="alert">
							{error}
						</p>
					) : null}
					<button className="continue" type="submit" disabled={busy || availability !== "available"}>
						{busy ? "Saving…" : "Continue"}
					</button>
				</form>
			</section>
		</AuthFrame>
	);
}
