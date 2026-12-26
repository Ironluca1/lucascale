import { useState, type FormEvent } from "react";
import { useAuth } from "../auth";
import { AuthFrame } from "../ui";

export function ResetPassword() {
	const { client, clearPasswordRecovery } = useAuth();
	const [password, setPassword] = useState("");
	const [confirm, setConfirm] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function submit(event: FormEvent) {
		event.preventDefault();
		if (!client) return;
		if (password.length < 6) {
			setError("Password needs at least 6 characters.");
			return;
		}
		if (password !== confirm) {
			setError("Passwords don't match.");
			return;
		}
		setError("");
		setBusy(true);
		const { error: updateError } = await client.auth.updateUser({ password });
		setBusy(false);
		if (updateError) {
			setError(updateError.message || "Couldn't update the password.");
			return;
		}
		clearPasswordRecovery();
	}

	return (
		<AuthFrame>
			<section className="gate-card" aria-labelledby="reset-title">
				<img className="gate-mark" src="/logo.png" alt="" width="40" height="40" />
				<h1 id="reset-title">Set a new password</h1>
				<p className="gate-switch">Choose a password for your LucaScale account.</p>
				<form onSubmit={(event) => void submit(event)}>
					<label htmlFor="new-password">New password</label>
					<input
						id="new-password"
						type="password"
						autoComplete="new-password"
						value={password}
						onChange={(event) => setPassword(event.target.value)}
						minLength={6}
						required
					/>
					<label htmlFor="confirm-password">Confirm password</label>
					<input
						id="confirm-password"
						type="password"
						autoComplete="new-password"
						value={confirm}
						onChange={(event) => setConfirm(event.target.value)}
						minLength={6}
						required
					/>
					<button className="continue" type="submit" disabled={busy}>
						{busy ? "Saving…" : "Save password"}
					</button>
				</form>
				{error ? (
					<p className="form-error" role="alert">
						{error}
					</p>
				) : null}
			</section>
		</AuthFrame>
	);
}
