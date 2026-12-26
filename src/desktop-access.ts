const UUID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

export async function resolveUserId(
	token: string,
	env: Env,
): Promise<string | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return null;
	const userRes = await fetch(new URL("/auth/v1/user", env.SUPABASE_URL), {
		headers: {
			apikey: env.SUPABASE_PUBLISHABLE_KEY,
			authorization: `Bearer ${token}`,
		},
	});
	if (!userRes.ok) return null;
	const user = (await userRes.json()) as { id?: unknown };
	if (typeof user.id !== "string" || !UUID.test(user.id)) return null;
	return user.id;
}

export async function profileHasDesktopAccess(
	userId: string,
	env: Env,
): Promise<boolean | null> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) return null;
	const url = new URL("/rest/v1/profiles", env.SUPABASE_URL);
	url.searchParams.set("select", "desktop_app_access");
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
		console.error("desktop access lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as { desktop_app_access?: boolean }[];
	return Boolean(rows[0]?.desktop_app_access);
}

export async function handleDesktopAccess(request: Request, env: Env): Promise<Response> {
	if (request.method !== "GET") {
		return json({ error: "Method not allowed" }, 405);
	}

	const header = request.headers.get("authorization") ?? "";
	const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
	if (token.length < 20 || token.length > 8_192) {
		return json({ error: "Sign in required." }, 401);
	}

	if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Desktop access is temporarily unavailable." }, 503);
	}

	const userId = await resolveUserId(token, env);
	if (!userId) return json({ error: "Sign in required." }, 401);

	const allowed = await profileHasDesktopAccess(userId, env);
	if (allowed === null) {
		return json({ error: "Could not check desktop access." }, 502);
	}

	return json({ allowed });
}
