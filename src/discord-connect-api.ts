import { CONNECT_TOKEN_PATTERN } from "./discord-config";
import { sha256Hex } from "./discord-crypto";
import {
	consumeConnectToken,
	insertDiscordLink,
	readConnectProfile,
	readConnectToken,
	readLinkByDiscord,
	readLinkByUser,
} from "./discord-store";
import { resolveUserId } from "./desktop-access";

const MAX_BODY_BYTES = 256;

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

function tokenFromRequest(request: Request, bodyToken?: unknown): string {
	if (typeof bodyToken === "string") return bodyToken.trim().toLowerCase();
	return new URL(request.url).searchParams.get("token")?.trim().toLowerCase() ?? "";
}

function tokenUsable(row: { expires_at: string; consumed_at: string | null } | null): boolean {
	if (!row || row.consumed_at) return false;
	const expires = Date.parse(row.expires_at);
	return Number.isFinite(expires) && expires > Date.now();
}

export async function handleDiscordConnect(request: Request, env: Env): Promise<Response> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY || !env.SUPABASE_PUBLISHABLE_KEY) {
		return json({ error: "Connect is temporarily unavailable." }, 503);
	}

	if (request.method === "GET") {
		const token = tokenFromRequest(request);
		if (!CONNECT_TOKEN_PATTERN.test(token)) {
			return json({ error: "This connect link is invalid or has expired." }, 400);
		}
		const row = await readConnectToken(env, await sha256Hex(token));
		if (!tokenUsable(row)) {
			return json({ error: "This connect link is invalid or has expired." }, 400);
		}
		return json({ ok: true });
	}

	if (request.method !== "POST") {
		return json({ error: "Method not allowed" }, 405);
	}

	const session = bearerToken(request);
	if (session.length < 20 || session.length > 8_192) {
		return json({ error: "Sign in required." }, 401);
	}

	const contentType = request.headers.get("content-type") || "";
	if (!contentType.includes("application/json")) {
		return json({ error: "Expected application/json" }, 415);
	}

	const raw = await request.arrayBuffer();
	if (raw.byteLength === 0 || raw.byteLength > MAX_BODY_BYTES) {
		return json({ error: "Invalid payload size" }, 413);
	}

	let body: { token?: unknown };
	try {
		body = JSON.parse(new TextDecoder().decode(raw)) as { token?: unknown };
	} catch {
		return json({ error: "Invalid JSON" }, 400);
	}

	const token = tokenFromRequest(request, body.token);
	if (!CONNECT_TOKEN_PATTERN.test(token)) {
		return json({ error: "This connect link is invalid or has expired." }, 400);
	}

	const userId = await resolveUserId(session, env);
	if (!userId) return json({ error: "Sign in required." }, 401);

	const profile = await readConnectProfile(env, userId);
	if (!profile) return json({ error: "Could not load your account." }, 502);
	if (profile.is_banned) return json({ error: "This account is suspended." }, 403);
	if (!profile.username) return json({ error: "Finish your profile first." }, 409);

	const tokenHash = await sha256Hex(token);
	const row = await readConnectToken(env, tokenHash);
	if (!row || !tokenUsable(row)) {
		const existing = await readLinkByUser(env, userId);
		if (existing) {
			return json({
				linked: true,
				discord_username: existing.discord_username,
			});
		}
		return json({ error: "This connect link is invalid or has expired." }, 400);
	}

	const byUser = await readLinkByUser(env, userId);
	if (byUser) {
		if (byUser.discord_user_id === row.discord_user_id) {
			await consumeConnectToken(env, tokenHash);
			return json({ linked: true, discord_username: byUser.discord_username });
		}
		return json({ error: "This LucaScale account is already linked to another Discord account." }, 409);
	}

	const byDiscord = await readLinkByDiscord(env, row.discord_user_id);
	if (byDiscord) {
		return json({ error: "This Discord account is already linked to another LucaScale account." }, 409);
	}

	const inserted = await insertDiscordLink(env, {
		user_id: userId,
		discord_user_id: row.discord_user_id,
		discord_username: row.discord_username,
	});
	if (inserted === "conflict") {
		const again = await readLinkByUser(env, userId);
		if (again?.discord_user_id === row.discord_user_id) {
			await consumeConnectToken(env, tokenHash);
			return json({ linked: true, discord_username: again.discord_username });
		}
		return json({ error: "This Discord account is already linked to another LucaScale account." }, 409);
	}
	if (inserted !== "ok") {
		return json({ error: "Could not link Discord." }, 502);
	}

	await consumeConnectToken(env, tokenHash);
	return json({ linked: true, discord_username: row.discord_username });
}
