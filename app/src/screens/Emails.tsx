import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth";
import { formatWhen } from "../ui";

type JobsEmailStatus = "received" | "in_review" | "closed";

type JobsEmailSummary = {
	id: string;
	subject: string;
	fromHeader: string;
	fromEnvelope: string;
	date: string;
	preview: string;
	attachmentCount: number;
	status: JobsEmailStatus;
};

const STATUS_OPTIONS: { value: JobsEmailStatus; label: string }[] = [
	{ value: "received", label: "Received" },
	{ value: "in_review", label: "In review" },
	{ value: "closed", label: "Closed" },
];

function statusLabel(status: JobsEmailStatus | undefined): string {
	return STATUS_OPTIONS.find((option) => option.value === status)?.label ?? "Received";
}

export function Emails() {
	const { client, profile } = useAuth();
	const [emails, setEmails] = useState<JobsEmailSummary[]>([]);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(true);
	const [savingId, setSavingId] = useState("");
	const [token, setToken] = useState("");

	useEffect(() => {
		if (!client || !profile?.is_ironluca) return;
		let cancelled = false;
		void (async () => {
			const { data } = await client.auth.getSession();
			const accessToken = data.session?.access_token;
			if (!accessToken) {
				if (!cancelled) {
					setError("Sign in required.");
					setLoading(false);
				}
				return;
			}
			if (!cancelled) setToken(accessToken);
			const jobsResponse = await fetch("/api/emails/jobs", {
				headers: { authorization: `Bearer ${accessToken}` },
			});
			if (cancelled) return;
			if (jobsResponse.status === 403) {
				setError("Owner access required.");
				setLoading(false);
				return;
			}
			if (!jobsResponse.ok) {
				setError("Jobs mail could not be loaded.");
				setLoading(false);
				return;
			}
			const jobsBody = (await jobsResponse.json()) as { emails?: JobsEmailSummary[] };
			setEmails(
				(jobsBody.emails ?? []).map((mail) => ({
					...mail,
					status: mail.status ?? "received",
				})),
			);
			setLoading(false);
		})();
		return () => {
			cancelled = true;
		};
	}, [client, profile?.is_ironluca]);

	async function saveStatus(id: string, status: JobsEmailStatus) {
		if (!token) return;
		setSavingId(id);
		setError("");
		const response = await fetch(`/api/emails/jobs/${id}`, {
			method: "PATCH",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ status }),
		});
		setSavingId("");
		if (!response.ok) {
			setError("The status could not be saved.");
			return;
		}
		setEmails((current) =>
			current.map((mail) => (mail.id === id ? { ...mail, status } : mail)),
		);
	}

	if (!profile) return null;
	if (!profile.is_ironluca || profile.is_banned) return <Navigate to="/jobs" replace />;

	const needle = query.trim().toLowerCase();
	const filtered = emails.filter((mail) => {
		const haystack =
			`${mail.subject} ${mail.fromHeader} ${mail.fromEnvelope} ${mail.preview} ${mail.id} ${statusLabel(mail.status)}`.toLowerCase();
		return haystack.includes(needle);
	});

	return (
		<section className="panel">
			<header className="panel-head">
				<div>
					<h1>Emails</h1>
					<p className="muted">Jobs mail sent to jobs@lucascale.xyz.</p>
				</div>
			</header>
			{error ? (
				<p className="form-error" role="alert">
					{error}
				</p>
			) : null}
			<label className="sr-only" htmlFor="email-search">
				Search mail
			</label>
			<input
				id="email-search"
				placeholder="Search subject, sender, text or job ID"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
			/>
			{loading ? <p className="empty">Loading mail.</p> : null}
			{!loading && !error ? (
				filtered.length === 0 ? (
					<p className="empty">No jobs mail yet.</p>
				) : (
					<ul className="thread-list">
						{filtered.map((mail) => (
							<li key={mail.id}>
								<div className="thread-row mail-row">
									<a className="thread-copy" href={`/emails/jobs/${mail.id}`}>
										<strong>{mail.subject || "(no subject)"}</strong>
										<small>
											{mail.fromHeader || mail.fromEnvelope}
											{mail.attachmentCount > 0
												? ` · ${mail.attachmentCount} attachment${mail.attachmentCount === 1 ? "" : "s"}`
												: ""}
										</small>
										<small>{mail.preview || "No text"}</small>
										<small className="mail-id">{mail.id}</small>
									</a>
									<span className="thread-when">
										<time>{formatWhen(mail.date)}</time>
										<label className="mail-status-label">
											<span className="sr-only">Status for {mail.subject || "jobs mail"}</span>
											<select
												value={mail.status}
												disabled={savingId === mail.id}
												onChange={(event) => {
													void saveStatus(mail.id, event.target.value as JobsEmailStatus);
												}}
											>
												{STATUS_OPTIONS.map((option) => (
													<option key={option.value} value={option.value}>
														{option.label}
													</option>
												))}
											</select>
										</label>
									</span>
								</div>
							</li>
						))}
					</ul>
				)
			) : null}
		</section>
	);
}
