import { resolveUserId } from "./desktop-access";
import { parseJobsApiPath, parseJobsViewerPath } from "./jobs-email-paths";
import {
	isJobsEmailStatus,
	listJobsEmails,
	readJobsAttachment,
	readJobsEmail,
	updateJobsEmailStatus,
} from "./jobs-email-store";

const MAX_STATUS_BODY_BYTES = 256;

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

export async function profileIsOwner(
	userId: string,
	env: Env,
): Promise<boolean | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const url = new URL("/rest/v1/profiles", env.SUPABASE_URL);
	url.searchParams.set("select", "is_ironluca,is_banned");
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
		console.error("owner lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as {
		is_ironluca?: boolean;
		is_banned?: boolean;
	}[];
	const profile = rows[0];
	if (!profile || profile.is_banned) return false;
	return Boolean(profile.is_ironluca);
}

async function requireOwner(
	request: Request,
	env: Env,
	methods: readonly string[] = ["GET"],
): Promise<{ userId: string } | Response> {
	if (!methods.includes(request.method)) {
		return json({ error: "Method not allowed" }, 405);
	}

	const token = bearerToken(request);
	if (token.length < 20 || token.length > 8_192) {
		return json({ error: "Sign in required." }, 401);
	}

	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Jobs mail is temporarily unavailable." }, 503);
	}

	const userId = await resolveUserId(token, env);
	if (!userId) return json({ error: "Sign in required." }, 401);

	const owner = await profileIsOwner(userId, env);
	if (owner === null) {
		return json({ error: "Could not check owner access." }, 502);
	}
	if (!owner) return json({ error: "Owner access required." }, 403);
	return { userId };
}

function contentDisposition(filename: string): string {
	const fallback = filename.replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
	return `inline; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

async function readStatusPatch(
	request: Request,
): Promise<{ status: "received" | "in_review" | "closed" } | Response> {
	const contentType = request.headers.get("content-type") || "";
	if (!contentType.includes("application/json")) {
		return json({ error: "Expected application/json" }, 415);
	}

	const raw = await request.arrayBuffer();
	if (raw.byteLength === 0 || raw.byteLength > MAX_STATUS_BODY_BYTES) {
		return json({ error: "Invalid payload size" }, 413);
	}

	let body: { status?: unknown };
	try {
		body = JSON.parse(new TextDecoder().decode(raw)) as { status?: unknown };
	} catch {
		return json({ error: "Invalid JSON" }, 400);
	}

	if (!isJobsEmailStatus(body.status)) {
		return json({ error: "Choose Received, In review or Closed." }, 400);
	}
	return { status: body.status };
}

export async function handleJobsEmailList(
	request: Request,
	env: Env,
): Promise<Response> {
	const auth = await requireOwner(request, env);
	if (auth instanceof Response) return auth;
	if (!env.EMAILS) {
		return json({ error: "Jobs mail is temporarily unavailable." }, 503);
	}
	return json({ emails: await listJobsEmails(env) });
}

export async function handleJobsEmailApi(
	request: Request,
	env: Env,
	pathname: string,
): Promise<Response> {
	const parsed = parseJobsApiPath(pathname);
	if (!parsed) return json({ error: "Not found" }, 404);

	const methods =
		parsed.attachmentIndex === null ? (["GET", "PATCH"] as const) : (["GET"] as const);
	const auth = await requireOwner(request, env, methods);
	if (auth instanceof Response) return auth;

	if (parsed.attachmentIndex === null) {
		if (request.method === "PATCH") {
			const patch = await readStatusPatch(request);
			if (patch instanceof Response) return patch;
			if (!env.EMAILS) {
				return json({ error: "Jobs mail is temporarily unavailable." }, 503);
			}
			const updated = await updateJobsEmailStatus(env, parsed.id, patch.status);
			if (!updated) return json({ error: "Not found" }, 404);
			return json({ id: updated.id, status: updated.status });
		}

		const record = await readJobsEmail(env, parsed.id);
		if (!record) return json({ error: "Not found" }, 404);
		return json(record);
	}

	const attachment = await readJobsAttachment(
		env,
		parsed.id,
		parsed.attachmentIndex,
	);
	if (!attachment) return json({ error: "Not found" }, 404);

	return new Response(attachment.bytes, {
		status: 200,
		headers: {
			"content-type": attachment.mimeType,
			"content-disposition": contentDisposition(attachment.filename),
			"cache-control": "no-store",
			"x-content-type-options": "nosniff",
		},
	});
}

export async function handleJobsEmailPage(
	request: Request,
	env: Env,
	pathname: string,
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") {
		return new Response("Method not allowed", { status: 405 });
	}
	if (!parseJobsViewerPath(pathname) || !env.ASSETS) {
		return new Response("Not Found", { status: 404 });
	}

	const page = await env.ASSETS.fetch(
		new Request(new URL("/emails/viewer.html", request.url), { method: "GET" }),
	);
	const headers = new Headers(page.headers);
	headers.set("cache-control", "no-store");
	headers.set("x-robots-tag", "noindex, nofollow");
	headers.set(
		"content-security-policy",
		"default-src 'self'; img-src 'self' blob: data:; frame-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
	);
	return new Response(page.body, { status: page.status, headers });
}
