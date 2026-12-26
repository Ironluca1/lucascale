import { DISCORD_SNOWFLAKE } from "./discord-config";

export type DiscordLink = {
	user_id: string;
	discord_user_id: string;
	discord_username: string;
	linked_at: string;
};

export type DiscordConnectToken = {
	token_hash: string;
	discord_user_id: string;
	discord_username: string;
	expires_at: string;
	consumed_at: string | null;
};

function secretHeaders(env: Env): HeadersInit {
	return {
		apikey: env.SUPABASE_SECRET_KEY!,
		authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
		"content-type": "application/json",
		"user-agent": "lucascale-worker",
	};
}

function restUrl(env: Env, table: string, query: Record<string, string>): URL {
	const url = new URL(`/rest/v1/${table}`, env.SUPABASE_URL);
	for (const [key, value] of Object.entries(query)) {
		url.searchParams.set(key, value);
	}
	return url;
}

export function cleanDiscordUsername(value: string | null | undefined): string {
	const cleaned = (value ?? "").trim().slice(0, 32);
	return cleaned.length > 0 ? cleaned : "discord-user";
}

export async function insertConnectToken(
	env: Env,
	row: {
		token_hash: string;
		discord_user_id: string;
		discord_username: string;
		expires_at: string;
	},
): Promise<boolean> {
	const res = await fetch(new URL("/rest/v1/discord_connect_tokens", env.SUPABASE_URL), {
		method: "POST",
		headers: {
			...secretHeaders(env),
			prefer: "return=minimal",
		},
		body: JSON.stringify(row),
	});
	if (!res.ok) {
		console.error("discord token insert failed", res.status);
		return false;
	}
	return true;
}

export async function readConnectToken(
	env: Env,
	tokenHash: string,
): Promise<DiscordConnectToken | null> {
	const res = await fetch(
		restUrl(env, "discord_connect_tokens", {
			select: "token_hash,discord_user_id,discord_username,expires_at,consumed_at",
			token_hash: `eq.${tokenHash}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("discord token lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as DiscordConnectToken[];
	return rows[0] ?? null;
}

export async function consumeConnectToken(env: Env, tokenHash: string): Promise<boolean> {
	const url = restUrl(env, "discord_connect_tokens", {
		token_hash: `eq.${tokenHash}`,
		consumed_at: "is.null",
	});
	const res = await fetch(url, {
		method: "PATCH",
		headers: {
			...secretHeaders(env),
			prefer: "return=representation",
		},
		body: JSON.stringify({ consumed_at: new Date().toISOString() }),
	});
	if (!res.ok) {
		console.error("discord token consume failed", res.status);
		return false;
	}
	const rows = (await res.json()) as DiscordConnectToken[];
	return rows.length === 1;
}

export async function readLinkByUser(
	env: Env,
	userId: string,
): Promise<DiscordLink | null> {
	const res = await fetch(
		restUrl(env, "discord_links", {
			select: "user_id,discord_user_id,discord_username,linked_at",
			user_id: `eq.${userId}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("discord link user lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as DiscordLink[];
	return rows[0] ?? null;
}

export async function readLinkByDiscord(
	env: Env,
	discordUserId: string,
): Promise<DiscordLink | null> {
	if (!DISCORD_SNOWFLAKE.test(discordUserId)) return null;
	const res = await fetch(
		restUrl(env, "discord_links", {
			select: "user_id,discord_user_id,discord_username,linked_at",
			discord_user_id: `eq.${discordUserId}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("discord link id lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as DiscordLink[];
	return rows[0] ?? null;
}

export async function insertDiscordLink(
	env: Env,
	row: {
		user_id: string;
		discord_user_id: string;
		discord_username: string;
	},
): Promise<"ok" | "conflict" | "error"> {
	const res = await fetch(new URL("/rest/v1/discord_links", env.SUPABASE_URL), {
		method: "POST",
		headers: {
			...secretHeaders(env),
			prefer: "return=minimal",
		},
		body: JSON.stringify(row),
	});
	if (res.ok) return "ok";
	if (res.status === 409) return "conflict";
	console.error("discord link insert failed", res.status);
	return "error";
}

export async function readConnectProfile(
	env: Env,
	userId: string,
): Promise<{ username: string | null; is_banned: boolean } | null> {
	const res = await fetch(
		restUrl(env, "profiles", {
			select: "username,is_banned",
			id: `eq.${userId}`,
			limit: "1",
		}),
		{ headers: secretHeaders(env) },
	);
	if (!res.ok) {
		console.error("discord profile lookup failed", res.status);
		return null;
	}
	const rows = (await res.json()) as { username?: string | null; is_banned?: boolean }[];
	const row = rows[0];
	if (!row) return null;
	return {
		username: row.username ?? null,
		is_banned: Boolean(row.is_banned),
	};
}
