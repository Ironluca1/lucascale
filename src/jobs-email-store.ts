import { jobsViewerUrl } from "./jobs-email-paths";

type ParsedAttachment = {
	filename: string | null;
	mimeType: string;
	disposition: string | null;
	related?: boolean;
	contentId?: string;
	content: ArrayBuffer | Uint8Array | string;
};

type ParsedEmail = {
	date?: string;
	html?: string;
	attachments?: ParsedAttachment[];
};

export const JOBS_EMAIL_STATUSES = ["received", "in_review", "closed"] as const;

export type JobsEmailStatus = (typeof JOBS_EMAIL_STATUSES)[number];

export type JobsAttachmentMeta = {
	index: number;
	filename: string;
	mimeType: string;
	size: number;
	contentId: string | null;
	inline: boolean;
};

export type JobsEmailRecord = {
	id: string;
	to: string;
	fromEnvelope: string;
	fromHeader: string;
	subject: string;
	date: string;
	text: string;
	html: string | null;
	attachments: JobsAttachmentMeta[];
	status: JobsEmailStatus;
};

export type JobsEmailSummary = {
	id: string;
	subject: string;
	fromHeader: string;
	fromEnvelope: string;
	date: string;
	preview: string;
	attachmentCount: number;
	status: JobsEmailStatus;
};

export function isJobsEmailStatus(value: unknown): value is JobsEmailStatus {
	return (
		typeof value === "string" &&
		(JOBS_EMAIL_STATUSES as readonly string[]).includes(value)
	);
}

export function jobsEmailStatus(value: unknown): JobsEmailStatus {
	return isJobsEmailStatus(value) ? value : "received";
}

function normalizeJobsEmail(raw: unknown): JobsEmailRecord | null {
	if (!raw || typeof raw !== "object") return null;
	const record = raw as JobsEmailRecord;
	if (typeof record.id !== "string") return null;
	return { ...record, status: jobsEmailStatus(record.status) };
}

function metaKey(id: string): string {
	return `jobs/${id}/meta.json`;
}

function attachmentKey(id: string, index: number): string {
	return `jobs/${id}/attachments/${index}`;
}

function attachmentBytes(content: ParsedAttachment["content"]): ArrayBuffer {
	if (typeof content === "string") {
		return new TextEncoder().encode(content).buffer;
	}
	if (content instanceof Uint8Array) {
		const copy = new Uint8Array(content.byteLength);
		copy.set(content);
		return copy.buffer;
	}
	return content;
}

function safeFilename(name: string | null, index: number): string {
	const trimmed = name?.trim() || `attachment-${index + 1}`;
	return trimmed.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 180);
}

function stripDangerousHtml(html: string): string {
	return html
		.replace(/<script[\s\S]*?<\/script>/gi, "")
		.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

export async function storeJobsEmail(
	env: Env,
	input: {
		parsed: ParsedEmail;
		to: string;
		fromEnvelope: string;
		fromHeader: string;
		subject: string;
		text: string;
	},
): Promise<string | null> {
	if (!env.EMAILS) {
		console.error("EMAILS KV binding is not configured");
		return null;
	}

	const id = crypto.randomUUID();
	const attachments = input.parsed.attachments ?? [];
	const stored: JobsAttachmentMeta[] = [];

	try {
		for (const [index, attachment] of attachments.entries()) {
			const bytes = attachmentBytes(attachment.content);
			const filename = safeFilename(attachment.filename, index);
			const mimeType = attachment.mimeType?.trim() || "application/octet-stream";
			await env.EMAILS.put(attachmentKey(id, index), bytes, {
				metadata: { filename, mimeType },
			});
			stored.push({
				index,
				filename,
				mimeType,
				size: bytes.byteLength,
				contentId: attachment.contentId?.replace(/^<|>$/g, "") || null,
				inline: attachment.disposition === "inline" || Boolean(attachment.related),
			});
		}

		const record: JobsEmailRecord = {
			id,
			to: input.to,
			fromEnvelope: input.fromEnvelope,
			fromHeader: input.fromHeader,
			subject: input.subject,
			date: input.parsed.date || new Date().toISOString(),
			text: input.text,
			html: input.parsed.html ? stripDangerousHtml(input.parsed.html) : null,
			attachments: stored,
			status: "received",
		};

		await env.EMAILS.put(metaKey(id), JSON.stringify(record));
		return id;
	} catch (error) {
		console.error("Failed to store jobs email", error);
		return null;
	}
}

export async function listJobsEmails(env: Env): Promise<JobsEmailSummary[]> {
	if (!env.EMAILS) return [];

	const ids: string[] = [];
	let cursor: string | undefined;
	do {
		const page = await env.EMAILS.list({ prefix: "jobs/", cursor });
		for (const key of page.keys) {
			const match = key.name.match(/^jobs\/([^/]+)\/meta\.json$/);
			if (match?.[1]) ids.push(match[1]);
		}
		cursor = page.list_complete ? undefined : page.cursor;
	} while (cursor);

	const records = await Promise.all(ids.map((id) => readJobsEmail(env, id)));
	return records
		.filter((row): row is JobsEmailRecord => Boolean(row))
		.map((row) => ({
			id: row.id,
			subject: row.subject,
			fromHeader: row.fromHeader,
			fromEnvelope: row.fromEnvelope,
			date: row.date,
			preview: row.text.replace(/\s+/g, " ").trim().slice(0, 140),
			attachmentCount: row.attachments.length,
			status: row.status,
		}))
		.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || b.id.localeCompare(a.id));
}

export async function readJobsEmail(
	env: Env,
	id: string,
): Promise<JobsEmailRecord | null> {
	if (!env.EMAILS) return null;
	const raw = await env.EMAILS.get(metaKey(id), "json");
	return normalizeJobsEmail(raw);
}

export async function updateJobsEmailStatus(
	env: Env,
	id: string,
	status: JobsEmailStatus,
): Promise<JobsEmailRecord | null> {
	if (!env.EMAILS) return null;
	const record = await readJobsEmail(env, id);
	if (!record) return null;
	const next: JobsEmailRecord = { ...record, status };
	await env.EMAILS.put(metaKey(id), JSON.stringify(next));
	return next;
}

export async function readJobsAttachment(
	env: Env,
	id: string,
	index: number,
): Promise<{ bytes: ArrayBuffer; filename: string; mimeType: string } | null> {
	if (!env.EMAILS) return null;
	const result = await env.EMAILS.getWithMetadata<{
		filename?: string;
		mimeType?: string;
	}>(attachmentKey(id, index), "arrayBuffer");
	if (!result.value) return null;
	return {
		bytes: result.value,
		filename: result.metadata?.filename || `attachment-${index + 1}`,
		mimeType: result.metadata?.mimeType || "application/octet-stream",
	};
}

export function jobsMailLink(env: Env, id: string): string {
	return jobsViewerUrl(env.PUBLIC_ORIGIN || "https://lucascale.xyz", id);
}
