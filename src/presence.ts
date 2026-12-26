import { profileHasDesktopAccess, resolveUserId } from "./desktop-access";

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

export function deviceLabel(userAgent: string): string {
	const ua = userAgent || "";
	if (/LucaScale-Desktop/i.test(ua)) return "LucaScale Desktop on Windows";

	let os = "Unknown device";
	if (/iPhone|iPad/.test(ua)) os = "iOS";
	else if (/Android/.test(ua)) os = "Android";
	else if (/Mac OS X/.test(ua)) os = "macOS";
	else if (/Windows/.test(ua)) os = "Windows";
	else if (/Linux/.test(ua)) os = "Linux";

	let browser = "Browser";
	if (/Edg\/|EdgiOS/.test(ua)) browser = "Edge";
	else if (/Chrome\/|CriOS/.test(ua)) browser = "Chrome";
	else if (/Firefox\/|FxiOS/.test(ua)) browser = "Firefox";
	else if (/Safari\//.test(ua)) browser = "Safari";

	return `${browser} on ${os}`.slice(0, 80);
}

export function clientIp(request: Request): string {
	const raw = request.headers.get("cf-connecting-ip")?.trim() ?? "";
	if (isInet(raw)) return raw;
	return "127.0.0.1";
}

export function clientCountry(request: Request): string | null {
	const fromCf = typeof request.cf?.country === "string" ? request.cf.country : "";
	const fromHeader = request.headers.get("cf-ipcountry") ?? "";
	const raw = (fromCf || fromHeader).trim().toUpperCase();
	if (!/^[A-Z]{2}$/.test(raw) || raw === "XX") return null;
	return raw;
}

function isInet(value: string): boolean {
	if (value.length < 2 || value.length > 45) return false;
	if (/^(\d{1,3}\.){3}\d{1,3}$/.test(value)) {
		return value.split(".").every((part) => {
			const n = Number(part);
			return n >= 0 && n <= 255;
		});
	}
	return value.includes(":") && /^[0-9a-f:]+$/i.test(value);
}

async function readPresenceBody(request: Request): Promise<{ source?: string }> {
	const contentType = request.headers.get("content-type") || "";
	if (!contentType.includes("application/json")) return {};
	const raw = await request.arrayBuffer();
	if (raw.byteLength === 0 || raw.byteLength > 1_024) return {};
	try {
		return JSON.parse(new TextDecoder().decode(raw)) as { source?: string };
	} catch {
		return {};
	}
}

export async function handlePresence(request: Request, env: Env): Promise<Response> {
	if (request.method !== "POST") {
		return json({ error: "Method not allowed" }, 405);
	}

	const header = request.headers.get("authorization") ?? "";
	const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
	if (token.length < 20 || token.length > 8_192) {
		return json({ error: "Sign in required." }, 401);
	}

	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Presence is temporarily unavailable." }, 503);
	}

	const body = await readPresenceBody(request);
	const desktop = body.source === "desktop";

	const userId = await resolveUserId(token, env);
	if (!userId) {
		return json({ error: "Sign in required." }, 401);
	}

	if (desktop) {
		const allowed = await profileHasDesktopAccess(userId, env);
		if (allowed === null) {
			return json({ error: "Could not verify desktop access." }, 502);
		}
		if (!allowed) {
			return json({ error: "Desktop access is not enabled for this account." }, 403);
		}
	}

	const ip = clientIp(request);
	const country = clientCountry(request);
	const userAgent = (request.headers.get("user-agent") || "unknown").slice(0, 512);
	const now = new Date().toISOString();
	const secretHeaders = {
		apikey: env.SUPABASE_SECRET_KEY,
		authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
		"content-type": "application/json",
		prefer: "resolution=merge-duplicates,return=minimal",
		"user-agent": "lucascale-worker",
	};

	const sessionRes = await fetch(
		new URL("/rest/v1/user_sessions?on_conflict=user_id,ip,user_agent", env.SUPABASE_URL),
		{
			method: "POST",
			headers: secretHeaders,
			body: JSON.stringify({
				user_id: userId,
				ip,
				user_agent: userAgent,
				device_label: deviceLabel(userAgent),
				last_seen: now,
				...(country ? { country } : {}),
			}),
		},
	);
	if (!sessionRes.ok) {
		console.error("session upsert failed", sessionRes.status);
		return json({ error: "Could not record this session." }, 502);
	}

	const profilePatch: { last_seen_at: string; working_at?: string } = {
		last_seen_at: now,
	};
	if (desktop) profilePatch.working_at = now;

	const profileRes = await fetch(
		new URL(`/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, env.SUPABASE_URL),
		{
			method: "PATCH",
			headers: {
				apikey: env.SUPABASE_SECRET_KEY,
				authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
				"content-type": "application/json",
				prefer: "return=minimal",
				"user-agent": "lucascale-worker",
			},
			body: JSON.stringify(profilePatch),
		},
	);
	if (!profileRes.ok) {
		console.error("last seen update failed", profileRes.status);
		return json({ error: "Could not record this session." }, 502);
	}

	return json({ ok: true });
}
