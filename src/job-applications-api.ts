import { resolveUserId } from "./desktop-access";
import { readLinkByUser } from "./discord-store";
import {
	listUserJobApplications,
	markJobApplicationPosted,
	readJobApplicationFile,
	readUserJobApplication,
	safeApplicationFilename,
	storeJobApplication,
	type JobApplicationFile,
	type JobApplicationRecord,
} from "./job-applications-store";
import { isJobSlug, jobOpening } from "./jobs-catalog";
import { clientIp } from "./presence";

const UUID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_REQUEST_BYTES = 26 * 1024 * 1024;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_EXTRAS = 2;
const FIELD_LIMITS = {
	fullName: 80,
	phone: 40,
	links: 500,
	coverLetter: 3_500,
} as const;
const RATE_LIMIT = 8;
const RATE_TTL_SECONDS = 60;

type SessionUser = {
	id: string;
	email: string;
};

type ApplicantProfile = {
	username: string | null;
	nickname: string | null;
	is_banned: boolean;
};

type StoredUpload = {
	bytes: ArrayBuffer;
	filename: string;
	mimeType: string;
	kind: "cv" | "extra";
};

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

function bearerToken(request: Request): string {
	const header = request.headers.get("authorization") ?? "";
	return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

function escapeDiscord(text: string): string {
	return text.replace(/([\\*_`~|])/g, "\\$1");
}

function clipField(value: string, max = 1_024): string {
	const trimmed = value.trim();
	if (trimmed.length <= max) return trimmed || "—";
	return `${trimmed.slice(0, max - 1)}…`;
}

async function resolveSessionUser(
	token: string,
	env: Env,
): Promise<SessionUser | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
	const userRes = await fetch(new URL("/auth/v1/user", env.SUPABASE_URL), {
		headers: {
			apikey: env.SUPABASE_PUBLISHABLE_KEY,
			authorization: `Bearer ${token}`,
		},
	});
	if (!userRes.ok) return null;
	const user = (await userRes.json()) as { id?: unknown; email?: unknown };
	if (typeof user.id !== "string" || !UUID.test(user.id)) return null;
	const email = typeof user.email === "string" ? user.email.trim() : "";
	return { id: user.id, email };
}

async function readApplicantProfile(
	env: Env,
	userId: string,
): Promise<ApplicantProfile | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const url = new URL("/rest/v1/profiles", env.SUPABASE_URL);
	url.searchParams.set("select", "username,nickname,is_banned");
	url.searchParams.set("id", `eq.${userId}`);
	url.searchParams.set("limit", "1");
	const res = await fetch(url, {
		headers: {
			apikey: env.SUPABASE_SECRET_KEY,
			authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
			"user-agent": "lucascale-worker",
		},
	});
	if (!res.ok) {
		console.error("job applicant profile lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as {
		username?: string | null;
		nickname?: string | null;
		is_banned?: boolean;
	}[];
	const row = rows[0];
	if (!row) return null;
	return {
		username: row.username ?? null,
		nickname: row.nickname ?? null,
		is_banned: Boolean(row.is_banned),
	};
}

async function applyRateLimited(env: Env, userId: string, ip: string): Promise<boolean> {
	if (!env.EMAILS) return false;
	const key = `job-apply-rl/${userId}/${ip}`;
	const current = Number((await env.EMAILS.get(key)) || "0");
	if (Number.isFinite(current) && current >= RATE_LIMIT) return true;
	const next = Number.isFinite(current) ? current + 1 : 1;
	await env.EMAILS.put(key, String(next), { expirationTtl: RATE_TTL_SECONDS });
	return false;
}

function sniffKind(bytes: Uint8Array): "pdf" | "png" | "jpeg" | null {
	if (
		bytes.length >= 4 &&
		bytes[0] === 0x25 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x44 &&
		bytes[3] === 0x46
	) {
		return "pdf";
	}
	if (
		bytes.length >= 8 &&
		bytes[0] === 0x89 &&
		bytes[1] === 0x50 &&
		bytes[2] === 0x4e &&
		bytes[3] === 0x47
	) {
		return "png";
	}
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
		return "jpeg";
	}
	return null;
}

function mimeFor(kind: "pdf" | "png" | "jpeg"): string {
	if (kind === "pdf") return "application/pdf";
	if (kind === "png") return "image/png";
	return "image/jpeg";
}

async function readUpload(
	value: File | string | null,
	kind: "cv" | "extra",
): Promise<StoredUpload | { error: string }> {
	if (!(value instanceof File) || value.size <= 0) {
		return { error: kind === "cv" ? "Upload your CV as a PDF." : "That extra file is empty." };
	}
	if (value.size > MAX_FILE_BYTES) {
		return { error: "Each file must be 8 MB or smaller." };
	}
	const bytes = await value.arrayBuffer();
	const sniffed = sniffKind(new Uint8Array(bytes));
	if (!sniffed) {
		return {
			error:
				kind === "cv"
					? "Upload your CV as a PDF."
					: "Extra files must be PDF, PNG, or JPG.",
		};
	}
	if (kind === "cv" && sniffed !== "pdf") {
		return { error: "Upload your CV as a PDF." };
	}
	const fallback = kind === "cv" ? "cv.pdf" : sniffed === "pdf" ? "file.pdf" : `file.${sniffed === "png" ? "png" : "jpg"}`;
	return {
		bytes,
		filename: safeApplicationFilename(value.name, fallback),
		mimeType: mimeFor(sniffed),
		kind,
	};
}

function fieldText(form: FormData, key: string, max: number, required: boolean): string | null {
	const raw = form.get(key);
	if (typeof raw !== "string") return required ? null : "";
	const value = raw.trim();
	if (required && value.length === 0) return null;
	if (value.length > max) return null;
	return value;
}

async function postApplicationDiscord(
	env: Env,
	record: JobApplicationRecord,
): Promise<boolean> {
	const webhook = env.DISCORD_APPLICATIONS_WEBHOOK_URL;
	if (!webhook) {
		console.error("DISCORD_APPLICATIONS_WEBHOOK_URL is not configured");
		return false;
	}

	const files = [];
	for (const file of record.files) {
		const stored = await readJobApplicationFile(env, file);
		if (!stored) return false;
		files.push(stored);
	}

	const payload = {
		username: "LucaScale Jobs",
		content: `<@${record.discordUserId}>`,
		allowed_mentions: { parse: [] as string[], users: [record.discordUserId] },
		embeds: [
			{
				title: `New application — ${record.title}`,
				color: 0xff4c1c,
				description: clipField(escapeDiscord(record.coverLetter), 3_500),
				fields: [
					{
						name: "Discord",
						value: clipField(escapeDiscord(record.discordUsername)),
						inline: true,
					},
					{
						name: "Discord ID",
						value: record.discordUserId,
						inline: true,
					},
					{
						name: "LucaScale",
						value: clipField(`@${record.username}`),
						inline: true,
					},
					{ name: "Full name", value: clipField(escapeDiscord(record.fullName)), inline: true },
					{ name: "Email", value: clipField(escapeDiscord(record.email || "—")), inline: true },
					{
						name: "Phone",
						value: clipField(escapeDiscord(record.phone || "—")),
						inline: true,
					},
					{
						name: "Portfolio / work links",
						value: clipField(escapeDiscord(record.links), 1_024),
						inline: false,
					},
					{
						name: "Files",
						value: clipField(
							record.files.map((file) => file.filename).join(", ") || "—",
						),
						inline: false,
					},
				],
				timestamp: record.createdAt,
				footer: { text: "LucaScale job application" },
			},
		],
	};

	const body = new FormData();
	body.set("payload_json", JSON.stringify(payload));
	for (const [index, file] of files.entries()) {
		body.append(
			`files[${index}]`,
			new File([file.bytes], file.filename, { type: file.mimeType }),
		);
	}

	const discordRes = await fetch(webhook, { method: "POST", body });
	if (!discordRes.ok) {
		const detail = await discordRes.text().catch(() => "");
		console.error("Applications Discord webhook failed", discordRes.status, detail.slice(0, 200));
		return false;
	}
	return true;
}

async function requireApplicant(
	request: Request,
	env: Env,
): Promise<
	| { error: Response }
	| {
			user: SessionUser;
			profile: ApplicantProfile & { username: string };
			discord: { discord_user_id: string; discord_username: string };
	  }
> {
	const token = bearerToken(request);
	if (token.length < 20 || token.length > 8_192) {
		return { error: json({ error: "Sign in required." }, 401) };
	}
	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
		return { error: json({ error: "Applications are temporarily unavailable." }, 503) };
	}

	const user = await resolveSessionUser(token, env);
	if (!user) return { error: json({ error: "Sign in required." }, 401) };

	const profile = await readApplicantProfile(env, user.id);
	if (!profile) return { error: json({ error: "Could not load your account." }, 502) };
	if (profile.is_banned) return { error: json({ error: "This account is suspended." }, 403) };
	if (!profile.username) return { error: json({ error: "Finish your profile first." }, 409) };

	const discord = await readLinkByUser(env, user.id);
	if (!discord) {
		return {
			error: json(
				{ error: "Connect Discord before you apply." },
				403,
			),
		};
	}

	return {
		user,
		profile: { ...profile, username: profile.username },
		discord: {
			discord_user_id: discord.discord_user_id,
			discord_username: discord.discord_username,
		},
	};
}

export async function handleJobApplications(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "GET") {
		return json({ error: "Method not allowed" }, 405);
	}

	const token = bearerToken(request);
	if (token.length < 20 || token.length > 8_192) {
		return json({ error: "Sign in required." }, 401);
	}
	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Applications are temporarily unavailable." }, 503);
	}

	const userId = await resolveUserId(token, env);
	if (!userId) return json({ error: "Sign in required." }, 401);

	return json({ applications: await listUserJobApplications(env, userId) });
}

export async function handleJobApply(request: Request, env: Env): Promise<Response> {
	if (request.method !== "POST") {
		return json({ error: "Method not allowed" }, 405);
	}

	const contentType = request.headers.get("content-type") || "";
	if (!contentType.includes("multipart/form-data")) {
		return json({ error: "Expected multipart/form-data" }, 415);
	}

	const declared = Number(request.headers.get("content-length") || "0");
	if (Number.isFinite(declared) && declared > MAX_REQUEST_BYTES) {
		return json({ error: "That application is too large." }, 413);
	}

	const applicant = await requireApplicant(request, env);
	if ("error" in applicant) return applicant.error;

	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Applications are temporarily unavailable." }, 503);
	}
	if (!env.DISCORD_APPLICATIONS_WEBHOOK_URL) {
		console.error("DISCORD_APPLICATIONS_WEBHOOK_URL is not configured");
		return json({ error: "Applications are temporarily unavailable." }, 503);
	}

	if (await applyRateLimited(env, applicant.user.id, clientIp(request))) {
		return json({ error: "Too many attempts. Try again shortly." }, 429);
	}

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ error: "Could not read that application." }, 400);
	}

	const slugRaw = form.get("slug");
	const slug = typeof slugRaw === "string" ? slugRaw.trim() : "";
	if (!isJobSlug(slug)) {
		return json({ error: "That job is not open." }, 400);
	}
	const job = jobOpening(slug);
	if (!job) return json({ error: "That job is not open." }, 400);

	const existing = await readUserJobApplication(env, applicant.user.id, slug);
	if (existing?.posted) {
		return json({ error: "You already applied for this job." }, 409);
	}
	if (existing) {
		const posted = await postApplicationDiscord(env, existing);
		if (!posted) {
			return json({ error: "Could not send your application. Try again." }, 502);
		}
		await markJobApplicationPosted(env, existing);
		return json({
			ok: true,
			application: {
				id: existing.id,
				slug: existing.slug,
				title: existing.title,
				createdAt: existing.createdAt,
			},
		});
	}

	const fullName = fieldText(form, "fullName", FIELD_LIMITS.fullName, true);
	const phone = fieldText(form, "phone", FIELD_LIMITS.phone, false);
	const links = fieldText(form, "links", FIELD_LIMITS.links, true);
	const coverLetter = fieldText(form, "coverLetter", FIELD_LIMITS.coverLetter, true);
	if (fullName === null || phone === null || links === null || coverLetter === null) {
		return json({ error: "Please fill in all required fields correctly." }, 400);
	}

	const cv = await readUpload(form.get("cv"), "cv");
	if ("error" in cv) return json({ error: cv.error }, 400);

	const extras = form.getAll("extra").filter((entry) => entry instanceof File && entry.size > 0);
	if (extras.length > MAX_EXTRAS) {
		return json({ error: "Upload at most two extra files." }, 400);
	}

	const uploads: StoredUpload[] = [cv];
	for (const extra of extras) {
		const parsed = await readUpload(extra, "extra");
		if ("error" in parsed) return json({ error: parsed.error }, 400);
		uploads.push(parsed);
	}

	const totalBytes = uploads.reduce((sum, file) => sum + file.bytes.byteLength, 0);
	if (totalBytes > MAX_REQUEST_BYTES) {
		return json({ error: "That application is too large." }, 413);
	}

	const id = crypto.randomUUID();
	const createdAt = new Date().toISOString();
	const files: JobApplicationFile[] = uploads.map((file, index) => ({
		index,
		filename: file.filename,
		mimeType: file.mimeType,
		size: file.bytes.byteLength,
		kind: file.kind,
		storagePath: "",
	}));
	const record: JobApplicationRecord = {
		id,
		userId: applicant.user.id,
		slug: job.slug,
		title: job.title,
		fullName,
		email: applicant.user.email,
		phone,
		links,
		coverLetter,
		username: applicant.profile.username,
		discordUserId: applicant.discord.discord_user_id,
		discordUsername: applicant.discord.discord_username,
		createdAt,
		posted: false,
		files,
	};

	const stored = await storeJobApplication(
		env,
		record,
		uploads.map((file) => ({
			bytes: file.bytes,
			filename: file.filename,
			mimeType: file.mimeType,
			kind: file.kind,
		})),
	);
	if (!stored) {
		const raced = await readUserJobApplication(env, applicant.user.id, slug);
		if (raced?.posted) {
			return json({ error: "You already applied for this job." }, 409);
		}
		if (raced) {
			const posted = await postApplicationDiscord(env, raced);
			if (!posted) {
				return json({ error: "Could not send your application. Try again." }, 502);
			}
			await markJobApplicationPosted(env, raced);
			return json({
				ok: true,
				application: {
					id: raced.id,
					slug: raced.slug,
					title: raced.title,
					createdAt: raced.createdAt,
				},
			});
		}
		return json({ error: "Could not save your application. Try again." }, 502);
	}

	const posted = await postApplicationDiscord(env, stored);
	if (!posted) {
		return json({ error: "Could not send your application. Try again." }, 502);
	}
	await markJobApplicationPosted(env, stored);

	return json({
		ok: true,
		application: {
			id: record.id,
			slug: record.slug,
			title: record.title,
			createdAt: record.createdAt,
		},
	});
}
