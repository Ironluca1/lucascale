import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "../auth";
import {
	isJobSlug,
	jobOpening,
	type JobApplicationSummary,
} from "../jobs";

const MAX_FILE_BYTES = 8 * 1024 * 1024;

export function JobApply() {
	const { slug } = useParams();
	const job = jobOpening(slug);
	const { client, session, profile } = useAuth();
	const userId = session?.user.id;
	const [discordName, setDiscordName] = useState<string | null>(null);
	const [discordLoaded, setDiscordLoaded] = useState(false);
	const [applied, setApplied] = useState<JobApplicationSummary | null>(null);
	const [fullName, setFullName] = useState(profile?.nickname ?? "");
	const [phone, setPhone] = useState("");
	const [links, setLinks] = useState("");
	const [coverLetter, setCoverLetter] = useState("");
	const [cvName, setCvName] = useState("");
	const [extraNames, setExtraNames] = useState<string[]>([]);
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (!client || !userId || !job) return;
		let cancelled = false;
		void (async () => {
			const { data: sessionData } = await client.auth.getSession();
			const accessToken = sessionData.session?.access_token;
			if (!accessToken) return;
			const [{ data }, response] = await Promise.all([
				client.rpc("my_discord_link"),
				fetch("/api/jobs/applications", {
					headers: { authorization: `Bearer ${accessToken}` },
				}),
			]);
			if (cancelled) return;
			const row = data as { discord_username?: string } | null;
			setDiscordName(row?.discord_username ?? null);
			setDiscordLoaded(true);
			if (!response.ok) {
				setError("Your applications could not be loaded.");
				return;
			}
			const body = (await response.json()) as { applications?: JobApplicationSummary[] };
			const match = (body.applications ?? []).find((item) => item.slug === job.slug) ?? null;
			setApplied(match);
		})();
		return () => {
			cancelled = true;
		};
	}, [client, job, userId]);

	if (!isJobSlug(slug) || !job) return <Navigate to="/jobs" replace />;

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!client || !session || !job || busy) return;
		const form = event.currentTarget;
		const data = new FormData(form);
		const cv = data.get("cv");
		if (!(cv instanceof File) || cv.size <= 0) {
			setError("Upload your CV as a PDF.");
			return;
		}
		if (cv.size > MAX_FILE_BYTES) {
			setError("Each file must be 8 MB or smaller.");
			return;
		}
		const extras = data.getAll("extra").filter((entry) => entry instanceof File && entry.size > 0);
		if (extras.length > 2) {
			setError("Upload at most two extra files.");
			return;
		}
		data.delete("extra");
		for (const extra of extras) data.append("extra", extra);
		for (const extra of extras) {
			if (extra instanceof File && extra.size > MAX_FILE_BYTES) {
				setError("Each file must be 8 MB or smaller.");
				return;
			}
		}

		setBusy(true);
		setError("");
		data.set("slug", job.slug);
		const { data: sessionData } = await client.auth.getSession();
		const accessToken = sessionData.session?.access_token;
		if (!accessToken) {
			setBusy(false);
			setError("Sign in required.");
			return;
		}
		const response = await fetch("/api/jobs/apply", {
			method: "POST",
			headers: { authorization: `Bearer ${accessToken}` },
			body: data,
		});
		const body = (await response.json().catch(() => ({}))) as {
			error?: string;
			application?: JobApplicationSummary;
		};
		setBusy(false);
		if (!response.ok) {
			setError(body.error || "Could not send your application. Try again.");
			return;
		}
		if (body.application) setApplied(body.application);
	}

	return (
		<section className="panel job-apply">
			<div className="job-apply-inner">
			<Link className="back" to="/jobs">
				Jobs
			</Link>
			<h1>{job.title}</h1>
			<p className="muted">{job.body}</p>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			{discordLoaded && !discordName ? (
				<p className="job-gate" role="status">
					Connect Discord before you apply. In the LucaScale jobs channel, press Connect
					account, then open the private link.
				</p>
			) : null}
			{applied ? (
				<p className="form-note">You already applied for this job.</p>
			) : null}
			{discordName && !applied ? (
				<form className="stack" onSubmit={(event) => void submit(event)}>
					<p className="muted">
						Applying as {discordName}
						{session?.user.email ? ` · ${session.user.email}` : ""}
						{profile?.username ? ` · @${profile.username}` : ""}
					</p>
					<label htmlFor="full-name">Full name</label>
					<input
						id="full-name"
						name="fullName"
						autoComplete="name"
						maxLength={80}
						required
						value={fullName}
						onChange={(event) => setFullName(event.target.value)}
					/>
					<label htmlFor="phone">Phone</label>
					<input
						id="phone"
						name="phone"
						type="tel"
						autoComplete="tel"
						maxLength={40}
						value={phone}
						onChange={(event) => setPhone(event.target.value)}
					/>
					<p className="field-hint">Optional</p>
					<label htmlFor="links">Portfolio / work links</label>
					<input
						id="links"
						name="links"
						maxLength={500}
						required
						value={links}
						onChange={(event) => setLinks(event.target.value)}
					/>
					<label htmlFor="cover-letter">Cover letter</label>
					<textarea
						id="cover-letter"
						name="coverLetter"
						maxLength={3500}
						required
						rows={8}
						value={coverLetter}
						onChange={(event) => setCoverLetter(event.target.value)}
					/>
					<label htmlFor="cv">CV</label>
					<label className="file" htmlFor="cv">
						{cvName || "Upload PDF"}
						<input
							id="cv"
							name="cv"
							type="file"
							accept="application/pdf,.pdf"
							required
							onChange={(event) => setCvName(event.target.files?.[0]?.name ?? "")}
						/>
					</label>
					<p className="field-hint">PDF, up to 8 MB.</p>
					<label htmlFor="extra">Portfolio or reel files</label>
					<label className="file" htmlFor="extra">
						{extraNames.length > 0 ? extraNames.join(", ") : "Upload up to two files"}
						<input
							id="extra"
							name="extra"
							type="file"
							accept="application/pdf,image/png,image/jpeg,.pdf,.png,.jpg,.jpeg"
							multiple
							onChange={(event) =>
								setExtraNames(
									Array.from(event.target.files ?? [])
										.slice(0, 2)
										.map((file) => file.name),
								)
							}
						/>
					</label>
					<p className="field-hint">Optional. PDF, PNG, or JPG, up to 8 MB each.</p>
					<button className="send" type="submit" disabled={busy}>
						{busy ? "Sending" : "Submit application"}
					</button>
				</form>
			) : null}
			</div>
		</section>
	);
}
