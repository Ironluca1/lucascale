function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

function secretHeaders(env: Env): HeadersInit {
	return {
		apikey: env.SUPABASE_SECRET_KEY!,
		authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
		"content-type": "application/json",
		"user-agent": "lucascale-worker",
	};
}

function randomCode(): string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

type HandoffBody = {
	access_token?: unknown;
	refresh_token?: unknown;
	expires_at?: unknown;
};

export async function handleDesktopHandoff(request: Request, env: Env): Promise<Response> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Handoff is temporarily unavailable." }, 503);
	}

	if (request.method === "POST") {
		const raw = await request.arrayBuffer();
		if (raw.byteLength === 0 || raw.byteLength > 16_384) {
			return json({ error: "Invalid payload." }, 413);
		}
		let body: HandoffBody;
		try {
			body = JSON.parse(new TextDecoder().decode(raw)) as HandoffBody;
		} catch {
			return json({ error: "Invalid JSON." }, 400);
		}
		const access = typeof body.access_token === "string" ? body.access_token.trim() : "";
		const refresh = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
		if (access.length < 20 || access.length > 8_192 || refresh.length < 20 || refresh.length > 8_192) {
			return json({ error: "Missing session tokens." }, 400);
		}
		let expiresAt: number | null = null;
		if (typeof body.expires_at === "number" && Number.isFinite(body.expires_at)) {
			expiresAt = Math.floor(body.expires_at);
		} else if (typeof body.expires_at === "string" && body.expires_at.trim()) {
			const n = Number(body.expires_at);
			if (Number.isFinite(n)) expiresAt = Math.floor(n);
		}

		for (let attempt = 0; attempt < 5; attempt++) {
			const code = randomCode();
			const res = await fetch(new URL("/rest/v1/desktop_handoffs", env.SUPABASE_URL), {
				method: "POST",
				headers: {
					...secretHeaders(env),
					prefer: "return=minimal",
				},
				body: JSON.stringify({
					code,
					access_token: access,
					refresh_token: refresh,
					expires_at: expiresAt,
				}),
			});
			if (res.ok) return json({ code });
			if (res.status !== 409) {
				console.error("handoff insert failed", res.status);
				return json({ error: "Could not create handoff." }, 502);
			}
		}
		return json({ error: "Could not create handoff." }, 502);
	}

	if (request.method === "GET") {
		const url = new URL(request.url);
		const code = (url.searchParams.get("code") || "").trim().toUpperCase();
		if (!/^[A-Z0-9]{6}$/.test(code)) {
			return json({ error: "Invalid code." }, 400);
		}

		const lookup = new URL("/rest/v1/desktop_handoffs", env.SUPABASE_URL);
		lookup.searchParams.set("select", "code,access_token,refresh_token,expires_at,created_at,consumed_at");
		lookup.searchParams.set("code", `eq.${code}`);
		lookup.searchParams.set("limit", "1");

		const res = await fetch(lookup, { headers: secretHeaders(env) });
		if (!res.ok) {
			console.error("handoff lookup failed", res.status);
			return json({ error: "Could not load handoff." }, 502);
		}
		const rows = (await res.json()) as {
			code: string;
			access_token: string;
			refresh_token: string;
			expires_at: number | null;
			created_at: string;
			consumed_at: string | null;
		}[];
		const row = rows[0];
		if (!row || row.consumed_at) {
			return json({ error: "Code expired or already used." }, 404);
		}
		const ageMs = Date.now() - Date.parse(row.created_at);
		if (!Number.isFinite(ageMs) || ageMs > 10 * 60 * 1000) {
			return json({ error: "Code expired or already used." }, 404);
		}

		const consume = await fetch(
			new URL(`/rest/v1/desktop_handoffs?code=eq.${encodeURIComponent(code)}`, env.SUPABASE_URL),
			{
				method: "PATCH",
				headers: {
					...secretHeaders(env),
					prefer: "return=minimal",
				},
				body: JSON.stringify({ consumed_at: new Date().toISOString() }),
			},
		);
		if (!consume.ok) {
			console.error("handoff consume failed", consume.status);
			return json({ error: "Could not consume handoff." }, 502);
		}

		return json({
			access_token: row.access_token,
			refresh_token: row.refresh_token,
			expires_at: row.expires_at,
		});
	}

	return json({ error: "Method not allowed" }, 405);
}
