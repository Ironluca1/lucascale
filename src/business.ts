function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

export function businessAssetRequest(request: Request): Request {
	const url = new URL(request.url);
	const last = url.pathname.split("/").pop() ?? "";
	if (!last.includes(".")) url.pathname = "/business/index.html";
	return new Request(url.toString(), { method: "GET" });
}

export function handlePublicConfig(request: Request, env: Env): Response {
	if (request.method !== "GET") {
		return json({ error: "Method not allowed" }, 405);
	}
	return json({
		supabaseUrl: env.SUPABASE_URL || "",
		supabasePublishableKey: env.SUPABASE_PUBLISHABLE_KEY || "",
		turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
	});
}

export async function handleBusiness(request: Request, env: Env): Promise<Response> {
	if (!env.ASSETS) return new Response("Not Found", { status: 404 });
	return env.ASSETS.fetch(businessAssetRequest(request));
}
