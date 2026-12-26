import { useEffect, useRef, useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import {
	cleanUsername,
	savePending,
	USERNAME,
	usernameStatusText,
	useUsernameAvailability,
} from "../signup";
import { AuthFrame } from "../ui";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Mode = "login" | "signup" | "forgot";

export function Login({ connectHint = false }: { connectHint?: boolean }) {
	const { client, config } = useAuth();
	const [mode, setMode] = useState<Mode>("login");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [username, setUsername] = useState("");
	const [nickname, setNickname] = useState("");
	const [token, setToken] = useState("");
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState(false);
	const widgetRef = useRef<HTMLDivElement>(null);
	const siteKey = config?.turnstileSiteKey ?? "";
	const signup = mode === "signup";
	const forgot = mode === "forgot";
	const availability = useUsernameAvailability(client, username, signup);

	useEffect(() => {
		if (!siteKey || !widgetRef.current) return;
		let widgetId = "";
		let timer = 0;
		const mount = () => {
			if (!widgetRef.current || !window.turnstile || widgetId) return;
			widgetId = window.turnstile.render(widgetRef.current, {
				sitekey: siteKey,
				callback: (next) => setToken(next),
				"expired-callback": () => setToken(""),
				"error-callback": () => setToken(""),
			});
		};
		if (window.turnstile) mount();
		else timer = window.setInterval(mount, 200);
		return () => {
			window.clearInterval(timer);
			if (widgetId) window.turnstile?.remove(widgetId);
		};
	}, [siteKey, mode]);

	const configured = Boolean(config?.supabaseUrl && config.supabasePublishableKey);
	const captchaReady = !siteKey || token.length > 0;
	const nick = nickname.trim();
	const signupReady =
		!signup ||
		(availability === "available" &&
			USERNAME.test(cleanUsername(username)) &&
			nick.length >= 1 &&
			nick.length <= 40);

	function switchMode(next: Mode) {
		setMode(next);
		setError("");
		setNotice("");
		setPassword("");
		setToken("");
	}

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!client) return;
		const next = email.trim();
		if (!EMAIL.test(next)) {
			setError("Enter a valid email address.");
			return;
		}

		if (forgot) {
			setError("");
			setNotice("");
			setBusy(true);
			const { error: resetError } = await client.auth.resetPasswordForEmail(next, {
				redirectTo: `${window.location.origin}/business/`,
				captchaToken: token || undefined,
			});
			setBusy(false);
			if (resetError) {
				setError("We couldn't send a reset email. Try again in a minute.");
				return;
			}
			setNotice("Check your email for a link to set a new password.");
			return;
		}

		if (password.length < 6) {
			setError("Password needs at least 6 characters.");
			return;
		}
		const cleaned = cleanUsername(username);
		if (signup && (!USERNAME.test(cleaned) || availability !== "available")) {
			setError(
				availability === "taken"
					? "That username isn't available."
					: "Use 3–20 letters, numbers, or underscores.",
			);
			return;
		}
		if (signup && (nick.length < 1 || nick.length > 40)) {
			setError("Nickname needs 1–40 characters.");
			return;
		}
		setError("");
		setNotice("");
		setBusy(true);

		if (signup) {
			savePending({ username: cleaned, nickname: nick });
			const { error: authError } = await client.auth.signUp({
				email: next,
				password,
				options: {
					captchaToken: token || undefined,
					data: { signup_username: cleaned, signup_nickname: nick },
					emailRedirectTo: `${window.location.origin}/business/`,
				},
			});
			setBusy(false);
			if (authError) {
				setError(authError.message || "We couldn't create that account.");
				return;
			}
			return;
		}

		const { error: authError } = await client.auth.signInWithPassword({
			email: next,
			password,
			options: { captchaToken: token || undefined },
		});
		setBusy(false);
		if (authError) {
			setError("Wrong email or password.");
			return;
		}
	}

	const statusText = usernameStatusText(availability);
	const title = forgot ? "Reset password" : signup ? "Sign up" : "Log in";

	return (
		<AuthFrame>
			<section className="gate-card" aria-labelledby="gate-title">
				<img className="gate-mark" src="/logo.png" alt="" width="40" height="40" />
				<h1 id="gate-title">{title}</h1>
				{connectHint && !forgot ? (
					<p className="gate-switch">
						Sign in or create an account to link Discord.
					</p>
				) : null}
				{forgot ? (
					<p className="gate-switch">
						Remembered it?{" "}
						<button type="button" className="text-button" onClick={() => switchMode("login")}>
							Log in
						</button>
					</p>
				) : (
					<p className="gate-switch">
						{mode === "login" ? "New to LucaScale? " : "Already have an account? "}
						<button
							type="button"
							className="text-button"
							onClick={() => switchMode(mode === "login" ? "signup" : "login")}
						>
							{mode === "login" ? "Sign up" : "Log in"}
						</button>
					</p>
				)}

				{configured ? (
					<form onSubmit={(event) => void submit(event)}>
						{signup ? (
							<>
								<label htmlFor="username">Username</label>
								<input
									id="username"
									value={username}
									onChange={(event) => setUsername(event.target.value.toLowerCase())}
									autoCapitalize="none"
									autoCorrect="off"
									spellCheck={false}
									autoComplete="username"
									placeholder="username"
									maxLength={20}
									required
								/>
								<p
									className={`field-status ${
										availability === "available"
											? "ok"
											: availability === "taken" ||
												  availability === "invalid" ||
												  availability === "error"
												? "bad"
												: "wait"
									}`}
									role="status"
								>
									{statusText ||
										"3–20 letters, numbers, or underscores. You can't change this later."}
								</p>
								<label htmlFor="nickname">Nickname</label>
								<input
									id="nickname"
									value={nickname}
									onChange={(event) => setNickname(event.target.value)}
									autoComplete="nickname"
									placeholder="Nickname"
									maxLength={40}
									required
								/>
							</>
						) : null}
						<label htmlFor="email">Email</label>
						<input
							id="email"
							type="email"
							name="email"
							autoComplete="email"
							placeholder="Email"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
							required
						/>
						{!forgot ? (
							<>
								<label htmlFor="password">Password</label>
								<input
									id="password"
									type="password"
									name="password"
									autoComplete={signup ? "new-password" : "current-password"}
									placeholder="Password"
									value={password}
									onChange={(event) => setPassword(event.target.value)}
									minLength={6}
									required
								/>
							</>
						) : null}
						{siteKey ? <div ref={widgetRef} className="turnstile" /> : null}
						<button
							className="continue"
							type="submit"
							disabled={busy || !captchaReady || !signupReady}
						>
							{busy
								? forgot
									? "Sending…"
									: signup
										? "Creating…"
										: "Signing in…"
								: forgot
									? "Send reset link"
									: signup
										? "Create account"
										: "Log in"}
						</button>
						{mode === "login" ? (
							<p className="gate-switch">
								<button type="button" className="text-button" onClick={() => switchMode("forgot")}>
									Forgot password?
								</button>
							</p>
						) : null}
					</form>
				) : (
					<p className="form-note">Sign-in isn't configured yet.</p>
				)}

				{error ? (
					<p className="form-error" role="alert">
						{error}
					</p>
				) : null}
				{notice ? (
					<p className="form-note" role="status">
						{notice}
					</p>
				) : null}
			</section>
			<p className="gate-legal">
				By continuing you agree to the <a href="/privacy">Privacy Policy</a>.
			</p>
		</AuthFrame>
	);
}
