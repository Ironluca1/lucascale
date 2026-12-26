import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { rememberDiscordConnectToken, takeDiscordConnectToken } from "../discord-connect";
import { useAuth } from "../auth";
import { Login } from "./Login";
import { AuthFrame, Loading } from "../ui";

type Status = "checking" | "ready" | "linking" | "done" | "error";

export function Connect() {
	const { ready, session, profile, profileLoaded } = useAuth();
	const location = useLocation();
	const navigate = useNavigate();
	const token = rememberDiscordConnectToken(location.search);
	const [status, setStatus] = useState<Status>("checking");
	const [message, setMessage] = useState("");
	const [discordName, setDiscordName] = useState("");
	const linkStarted = useRef(false);

	useEffect(() => {
		if (!token) {
			setStatus("error");
			setMessage("This connect link is invalid or has expired.");
			return;
		}
		if (session) {
			setStatus("ready");
			return;
		}
		let cancelled = false;
		void fetch(`/api/discord/connect?token=${encodeURIComponent(token)}`)
			.then(async (response) => {
				const body = (await response.json()) as { error?: string };
				if (cancelled) return;
				if (!response.ok) {
					setStatus("error");
					setMessage(body.error || "This connect link is invalid or has expired.");
					return;
				}
				setStatus("ready");
			})
			.catch(() => {
				if (cancelled) return;
				setStatus("error");
				setMessage("Could not check this connect link.");
			});
		return () => {
			cancelled = true;
		};
	}, [session, token]);

	useEffect(() => {
		if (status !== "ready" || !ready || !session || !profileLoaded) return;
		if (!profile) return;
		if (profile.is_banned) {
			setStatus("error");
			setMessage("This account is suspended.");
			return;
		}
		if (!profile.username) {
			navigate("/welcome", { replace: true });
			return;
		}
		if (!token || linkStarted.current) return;

		linkStarted.current = true;
		setStatus("linking");
		void fetch("/api/discord/connect", {
			method: "POST",
			headers: {
				authorization: `Bearer ${session.access_token}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ token }),
		})
			.then(async (response) => {
				const body = (await response.json()) as {
					error?: string;
					discord_username?: string;
				};
				if (!response.ok) {
					setStatus("error");
					setMessage(body.error || "Could not link Discord.");
					return;
				}
				takeDiscordConnectToken();
				setDiscordName(body.discord_username || "Discord");
				setStatus("done");
			})
			.catch(() => {
				setStatus("error");
				setMessage("Could not link Discord.");
			});
	}, [navigate, profile, profileLoaded, ready, session, status, token]);

	if (!ready || (session && !profileLoaded) || status === "checking" || status === "linking") {
		return (
			<AuthFrame>
				<Loading label={status === "linking" ? "Connecting Discord" : "Loading"} />
			</AuthFrame>
		);
	}

	if (status === "error") {
		return (
			<AuthFrame>
				<section className="gate-card" aria-labelledby="connect-title">
					<img className="gate-mark" src="/logo.png" alt="" width="40" height="40" />
					<h1 id="connect-title">Connect Discord</h1>
					<p className="form-error" role="alert">
						{message}
					</p>
					<p className="gate-switch">
						Ask for a new Connect account link in Discord, then open it again.
					</p>
				</section>
			</AuthFrame>
		);
	}

	if (!session) {
		return <Login connectHint />;
	}

	if (status === "done") {
		return (
			<AuthFrame>
				<section className="gate-card" aria-labelledby="connect-title">
					<img className="gate-mark" src="/logo.png" alt="" width="40" height="40" />
					<h1 id="connect-title">Discord connected</h1>
					<p className="gate-switch">
						{discordName} is now linked to this LucaScale account.
					</p>
					<Link className="continue" to="/jobs">
						Continue
					</Link>
				</section>
			</AuthFrame>
		);
	}

	return (
		<AuthFrame>
			<Loading label="Connecting Discord" />
		</AuthFrame>
	);
}
