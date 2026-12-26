export type JobApplicationFile = {
	index: number;
	filename: string;
	mimeType: string;
	size: number;
	kind: "cv" | "extra";
	storagePath: string;
};

export type JobApplicationRecord = {
	id: string;
	userId: string;
	slug: string;
	title: string;
	fullName: string;
	email: string;
	phone: string;
	links: string;
	coverLetter: string;
	username: string;
	discordUserId: string;
	discordUsername: string;
	createdAt: string;
	posted: boolean;
	files: JobApplicationFile[];
};

export type JobApplicationSummary = {
	id: string;
	slug: string;
	title: string;
	createdAt: string;
};

type ApplicationRow = {
	id: string;
	user_id: string;
	job_slug: string;
	job_title: string;
	full_name: string;
	email: string;
	phone: string;
	links: string;
	cover_letter: string;
	username: string;
	discord_user_id: string;
	discord_username: string;
	posted: boolean;
	created_at: string;
};

type FileRow = {
	application_id: string;
	file_index: number;
	filename: string;
	mime_type: string;
	size_bytes: number;
	kind: "cv" | "extra";
	storage_path: string;
};

const BUCKET = "job-applications";

function secretHeaders(env: Env, contentType?: string): HeadersInit {
	const headers: Record<string, string> = {
		apikey: env.SUPABASE_SECRET_KEY!,
		authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
		"user-agent": "lucascale-worker",
	};
	if (contentType) headers["content-type"] = contentType;
	return headers;
}

function restUrl(env: Env, table: string, query: Record<string, string>): URL {
	const url = new URL(`/rest/v1/${table}`, env.SUPABASE_URL);
	for (const [key, value] of Object.entries(query)) {
		url.searchParams.set(key, value);
	}
	return url;
}

function storageUrl(env: Env, path: string): URL {
	const encoded = path
		.split("/")
		.map((segment) => encodeURIComponent(segment))
		.join("/");
	return new URL(`/storage/v1/object/${BUCKET}/${encoded}`, env.SUPABASE_URL);
}

export function safeApplicationFilename(name: string | null | undefined, fallback: string): string {
	const trimmed = name?.trim() || fallback;
	return trimmed.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 180);
}

function fileStoragePath(userId: string, applicationId: string, index: number, filename: string): string {
	return `${userId}/${applicationId}/${index}-${filename}`;
}

function toRecord(row: ApplicationRow, files: FileRow[]): JobApplicationRecord {
	return {
		id: row.id,
		userId: row.user_id,
		slug: row.job_slug,
		title: row.job_title,
		fullName: row.full_name,
		email: row.email,
		phone: row.phone,
		links: row.links,
		coverLetter: row.cover_letter,
		username: row.username,
		discordUserId: row.discord_user_id,
		discordUsername: row.discord_username,
		createdAt: row.created_at,
		posted: Boolean(row.posted),
		files: files
			.slice()
			.sort((a, b) => a.file_index - b.file_index)
			.map((file) => ({
				index: file.file_index,
				filename: file.filename,
				mimeType: file.mime_type,
				size: file.size_bytes,
				kind: file.kind,
				storagePath: file.storage_path,
			})),
	};
}

async function readFiles(env: Env, applicationId: string): Promise<FileRow[] | null> {
	const res = await fetch(
		restUrl(env, "job_application_files", {
			select: "application_id,file_index,filename,mime_type,size_bytes,kind,storage_path",
			application_id: `eq.${applicationId}`,
			order: "file_index.asc",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("job application files lookup failed", res.status);
		return null;
	}
	return (await res.json()) as FileRow[];
}

export async function readJobApplication(
	env: Env,
	id: string,
): Promise<JobApplicationRecord | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const res = await fetch(
		restUrl(env, "job_applications", {
			select:
				"id,user_id,job_slug,job_title,full_name,email,phone,links,cover_letter,username,discord_user_id,discord_username,posted,created_at",
			id: `eq.${id}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("job application lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as ApplicationRow[];
	const row = rows[0];
	if (!row) return null;
	const files = await readFiles(env, row.id);
	if (!files) return null;
	return toRecord(row, files);
}

export async function readUserJobApplication(
	env: Env,
	userId: string,
	slug: string,
): Promise<JobApplicationRecord | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const res = await fetch(
		restUrl(env, "job_applications", {
			select:
				"id,user_id,job_slug,job_title,full_name,email,phone,links,cover_letter,username,discord_user_id,discord_username,posted,created_at",
			user_id: `eq.${userId}`,
			job_slug: `eq.${slug}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("job application user lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as ApplicationRow[];
	const row = rows[0];
	if (!row) return null;
	const files = await readFiles(env, row.id);
	if (!files) return null;
	return toRecord(row, files);
}

export async function listUserJobApplications(
	env: Env,
	userId: string,
): Promise<JobApplicationSummary[]> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return [];
	const res = await fetch(
		restUrl(env, "job_applications", {
			select: "id,job_slug,job_title,created_at",
			user_id: `eq.${userId}`,
			posted: "eq.true",
			order: "created_at.desc",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("job application list failed", res.status);
		return [];
	}
	const rows = (await res.json()) as {
		id?: string;
		job_slug?: string;
		job_title?: string;
		created_at?: string;
	}[];
	return rows
		.filter(
			(row) =>
				typeof row.id === "string" &&
				typeof row.job_slug === "string" &&
				typeof row.job_title === "string" &&
				typeof row.created_at === "string",
		)
		.map((row) => ({
			id: row.id!,
			slug: row.job_slug!,
			title: row.job_title!,
			createdAt: row.created_at!,
		}));
}

export async function readJobApplicationFile(
	env: Env,
	file: JobApplicationFile,
): Promise<{ bytes: ArrayBuffer; filename: string; mimeType: string } | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const res = await fetch(storageUrl(env, file.storagePath), {
		headers: secretHeaders(env),
	});
	if (!res.ok) {
		console.error("job application file download failed", res.status);
		return null;
	}
	return {
		bytes: await res.arrayBuffer(),
		filename: file.filename,
		mimeType: file.mimeType,
	};
}

export async function storeJobApplication(
	env: Env,
	record: JobApplicationRecord,
	files: { bytes: ArrayBuffer; filename: string; mimeType: string; kind: "cv" | "extra" }[],
): Promise<JobApplicationRecord | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
		console.error("Supabase is not configured for job applications");
		return null;
	}

	const storedFiles: JobApplicationFile[] = [];
	try {
		for (const [index, file] of files.entries()) {
			const storagePath = fileStoragePath(record.userId, record.id, index, file.filename);
			const upload = await fetch(storageUrl(env, storagePath), {
				method: "POST",
				headers: {
					...secretHeaders(env, file.mimeType),
					"x-upsert": "true",
				},
				body: file.bytes,
			});
			if (!upload.ok) {
				console.error("job application file upload failed", upload.status);
				return null;
			}
			storedFiles.push({
				index,
				filename: file.filename,
				mimeType: file.mimeType,
				size: file.bytes.byteLength,
				kind: file.kind,
				storagePath,
			});
		}

		const insert = await fetch(new URL("/rest/v1/job_applications", env.SUPABASE_URL), {
			method: "POST",
			headers: {
				...secretHeaders(env, "application/json"),
				prefer: "return=representation",
			},
			body: JSON.stringify({
				id: record.id,
				user_id: record.userId,
				job_slug: record.slug,
				job_title: record.title,
				full_name: record.fullName,
				email: record.email,
				phone: record.phone,
				links: record.links,
				cover_letter: record.coverLetter,
				username: record.username,
				discord_user_id: record.discordUserId,
				discord_username: record.discordUsername,
				posted: false,
				created_at: record.createdAt,
			}),
		});
		if (insert.status === 409) return null;
		if (!insert.ok) {
			console.error("job application insert failed", insert.status);
			return null;
		}

		const fileInsert = await fetch(new URL("/rest/v1/job_application_files", env.SUPABASE_URL), {
			method: "POST",
			headers: {
				...secretHeaders(env, "application/json"),
				prefer: "return=minimal",
			},
			body: JSON.stringify(
				storedFiles.map((file) => ({
					application_id: record.id,
					file_index: file.index,
					filename: file.filename,
					mime_type: file.mimeType,
					size_bytes: file.size,
					kind: file.kind,
					storage_path: file.storagePath,
				})),
			),
		});
		if (!fileInsert.ok) {
			console.error("job application files insert failed", fileInsert.status);
			return null;
		}

		return { ...record, files: storedFiles, posted: false };
	} catch (error) {
		console.error("Failed to store job application", error);
		return null;
	}
}

export async function markJobApplicationPosted(
	env: Env,
	record: JobApplicationRecord,
): Promise<boolean> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return false;
	const res = await fetch(
		restUrl(env, "job_applications", {
			id: `eq.${record.id}`,
		}),
		{
			method: "PATCH",
			headers: {
				...secretHeaders(env, "application/json"),
				prefer: "return=minimal",
			},
			body: JSON.stringify({ posted: true }),
		},
	);
	if (!res.ok) {
		console.error("job application post mark failed", res.status);
		return false;
	}
	return true;
}
