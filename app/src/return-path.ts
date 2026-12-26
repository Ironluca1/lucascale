const MAIL_VIEWER =
	/^\/emails\/jobs\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const STORAGE_KEY = "lucascale.jobs.next";

export function safeJobsReturnPath(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const path = raw.trim();
	return MAIL_VIEWER.test(path) ? path : null;
}

export function rememberJobsReturnPath(search: string): string | null {
	const next = safeJobsReturnPath(new URLSearchParams(search).get("next"));
	if (next) sessionStorage.setItem(STORAGE_KEY, next);
	return next ?? safeJobsReturnPath(sessionStorage.getItem(STORAGE_KEY));
}

export function takeJobsReturnPath(search: string): string | null {
	const next = rememberJobsReturnPath(search);
	if (next) sessionStorage.removeItem(STORAGE_KEY);
	return next;
}
