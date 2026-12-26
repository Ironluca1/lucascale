const UUID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isJobsEmailId(value: string): boolean {
	return UUID.test(value);
}

export function jobsViewerPath(id: string): string {
	return `/emails/jobs/${id}`;
}

export function jobsViewerUrl(origin: string, id: string): string {
	return `${origin.replace(/\/$/, "")}${jobsViewerPath(id)}`;
}

export function parseJobsViewerPath(pathname: string): string | null {
	const match = pathname.match(/^\/emails\/jobs\/([^/]+)\/?$/);
	if (!match?.[1] || !isJobsEmailId(match[1])) return null;
	return match[1].toLowerCase();
}

export function parseJobsApiPath(
	pathname: string,
): { id: string; attachmentIndex: number | null } | null {
	const attachment = pathname.match(
		/^\/api\/emails\/jobs\/([^/]+)\/attachments\/(\d+)$/,
	);
	if (attachment?.[1] && isJobsEmailId(attachment[1])) {
		return {
			id: attachment[1].toLowerCase(),
			attachmentIndex: Number(attachment[2]),
		};
	}
	const meta = pathname.match(/^\/api\/emails\/jobs\/([^/]+)$/);
	if (!meta?.[1] || !isJobsEmailId(meta[1])) return null;
	return { id: meta[1].toLowerCase(), attachmentIndex: null };
}

export function safeJobsReturnPath(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const path = raw.trim();
	if (parseJobsViewerPath(path)) return path.replace(/\/$/, "");
	return null;
}
