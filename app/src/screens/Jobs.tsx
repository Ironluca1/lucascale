import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth";
import { JOB_OPENINGS, type JobApplicationSummary } from "../jobs";

export function Jobs() {
	const { client, session } = useAuth();
	const userId = session?.user.id;
	const [discordName, setDiscordName] = useState<string | null>(null);
	const [discordLoaded, setDiscordLoaded] = useState(false);
	const [applications, setApplications] = useState<JobApplicationSummary[]>([]);
	const [error, setError] = useState("");

	useEffect(() => {
		if (!client || !userId) return;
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
			setApplications(body.applications ?? []);
		})();
		return () => {
			cancelled = true;
		};
	}, [client, userId]);

	const applied = new Set(applications.map((row) => row.slug));

	return (
		<section className="panel jobs-page">
			<header className="jobs-hero">
				<h1>Work at LucaScale</h1>
				<p>
					Design, video, community, web and development. Each role has its own
					application.
				</p>
				<a className="jobs-hero-cta" href="#open-jobs">
					See all jobs
				</a>
				{discordLoaded && !discordName ? (
					<p className="jobs-hero-note" role="status">
						Connect Discord before you apply. In the LucaScale jobs channel, press
						Connect account, then open the private link.
					</p>
				) : null}
				{discordName ? (
					<p className="jobs-hero-note">Connected as {discordName}.</p>
				) : null}
			</header>
			<section className="jobs-open" id="open-jobs" aria-labelledby="open-jobs-title">
				<h2 id="open-jobs-title">Open jobs</h2>
				{error ? (
					<p className="form-error" role="alert">
						{error}
					</p>
				) : null}
				<ul className="jobs-list">
					{JOB_OPENINGS.map((job) => (
						<li key={job.slug}>
							<Link to={`/jobs/${job.slug}`}>
								<span>
									<strong>{job.title}</strong>
									<small>{job.summary}</small>
								</span>
								<span className="jobs-list-action">
									{applied.has(job.slug) ? "Applied" : "Apply"}
								</span>
							</Link>
						</li>
					))}
				</ul>
			</section>
		</section>
	);
}
