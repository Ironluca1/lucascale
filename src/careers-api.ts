import { clientIp } from "./presence";
import { isJobsEmailId } from "./jobs-email-paths";
import { readJobsEmail } from "./jobs-email-store";

const MAX_BODY_BYTES = 512;
const LOOKUP_ERROR = "That job ID was not found.";
const RATE_LIMIT = 12;
const RATE_TTL_SECONDS = 60;

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

async function careersRateLimited(env: Env, ip: string): Promise<boolean> {
	if (!env.EMAILS) return false;
	const key = `careers-rl/${ip}`;
	const current = Number((await env.EMAILS.get(key)) || "0");
	if (Number.isFinite(current) && current >= RATE_LIMIT) return true;
	const next = Number.isFinite(current) ? current + 1 : 1;
	await env.EMAILS.put(key, String(next), { expirationTtl: RATE_TTL_SECONDS });
	return false;
}

export async function handleCareersStatus(
	request: Request,
	env: Env,
): Promise<Response> {
	if (request.method !== "POST") {
		return json({ error: "Method not allowed" }, 405);
	}

	const contentType = request.headers.get("content-type") || "";
	if (!contentType.includes("application/json")) {
		return json({ error: "Expected application/json" }, 415);
	}

	const raw = await request.arrayBuffer();
	if (raw.byteLength === 0 || raw.byteLength > MAX_BODY_BYTES) {
		return json({ error: "Invalid payload size" }, 413);
	}

	let body: { id?: unknown };
	try {
		body = JSON.parse(new TextDecoder().decode(raw)) as { id?: unknown };
	} catch {
		return json({ error: "Invalid JSON" }, 400);
	}

	if (!env.EMAILS) {
		return json({ error: "Status lookup is temporarily unavailable." }, 503);
	}

	if (await careersRateLimited(env, clientIp(request))) {
		return json({ error: "Too many attempts. Try again shortly." }, 429);
	}

	const id = typeof body.id === "string" ? body.id.trim().toLowerCase() : "";
	if (!isJobsEmailId(id)) {
		return json({ error: LOOKUP_ERROR }, 404);
	}

	const record = await readJobsEmail(env, id);
	if (!record) {
		return json({ error: LOOKUP_ERROR }, 404);
	}

	return json({ status: record.status });
}
