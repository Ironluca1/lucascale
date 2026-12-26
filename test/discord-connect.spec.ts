import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src";
import { CONNECT_BUTTON_ID, DISCORD_GUILD_ID } from "../src/discord-config";
import { bytesToHex, sha256Hex } from "../src/discord-crypto";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DISCORD_USER_ID = "222222222222222222";
const SESSION = "a".repeat(32);
const TOKEN = "b".repeat(64);

type KeyPair = {
	publicKeyHex: string;
	privateKey: CryptoKey;
};

async function makeKeys(): Promise<KeyPair> {
	const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
		"sign",
		"verify",
	])) as CryptoKeyPair;
	const raw = await crypto.subtle.exportKey("raw", pair.publicKey);
	return { publicKeyHex: bytesToHex(raw), privateKey: pair.privateKey };
}

async function signBody(privateKey: CryptoKey, timestamp: string, body: string): Promise<string> {
	const signature = await crypto.subtle.sign(
		{ name: "Ed25519" },
		privateKey,
		new TextEncoder().encode(timestamp + body),
	);
	return bytesToHex(signature);
}

function discordEnv(keys: KeyPair, overrides: Record<string, unknown> = {}) {
	return {
		...env,
		SUPABASE_URL: "https://example.supabase.co",
		SUPABASE_PUBLISHABLE_KEY: "publishable-key",
		SUPABASE_SECRET_KEY: "secret-key",
		DISCORD_PUBLIC_KEY: keys.publicKeyHex,
		DISCORD_BOT_TOKEN: "bot-token",
		PUBLIC_ORIGIN: "https://lucascale.xyz",
		...overrides,
	};
}

async function signedInteraction(
	keys: KeyPair,
	payload: unknown,
	headers: HeadersInit = {},
): Promise<Request> {
	const body = JSON.stringify(payload);
	const timestamp = String(Math.floor(Date.now() / 1000));
	return new Request("http://example.com/api/discord/interactions", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"X-Signature-Ed25519": await signBody(keys.privateKey, timestamp, body),
			"X-Signature-Timestamp": timestamp,
			...headers,
		},
		body,
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Discord connect", () => {
	it("rejects an invalid Discord signature", async () => {
		const keys = await makeKeys();
		const request = new Request("http://example.com/api/discord/interactions", {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"X-Signature-Ed25519": "aa".repeat(64),
				"X-Signature-Timestamp": "1",
			},
			body: JSON.stringify({ type: 1 }),
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, discordEnv(keys), ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(401);
	});

	it("answers a signed Discord ping", async () => {
		const keys = await makeKeys();
		vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
		const request = await signedInteraction(keys, { type: 1 });
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, discordEnv(keys), ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ type: 1 });
	});

	it("posts the connect message as an embed", async () => {
		const keys = await makeKeys();
		let posted: { content?: string; embeds?: { title?: string; description?: string }[] } | null =
			null;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			if (url.includes("/channels/") && url.endsWith("/messages") && init?.method === "POST") {
				posted = JSON.parse(String(init.body)) as {
					content?: string;
					embeds?: { title?: string; description?: string }[];
				};
				return new Response(JSON.stringify({ id: "1" }), { status: 200 });
			}
			return new Response("unexpected", { status: 500 });
		});

		const request = await signedInteraction(keys, {
			type: 2,
			guild_id: DISCORD_GUILD_ID,
			member: {
				permissions: "8",
				user: { id: DISCORD_USER_ID, username: "admin" },
			},
			data: { name: "post-connect" },
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, discordEnv(keys), ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(200);
		expect(posted?.content).toBeUndefined();
		expect(posted?.embeds?.[0]?.title).toBe("Connect your LucaScale account");
		expect(posted?.embeds?.[0]?.description).toContain("Connect account");
	});

	it("issues a personal connect link when the button is pressed", async () => {
		const keys = await makeKeys();
		const inserts: unknown[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			if (url.includes("/rest/v1/discord_connect_tokens") && init?.method === "POST") {
				inserts.push(JSON.parse(String(init.body)));
				return new Response(null, { status: 201 });
			}
			return new Response("unexpected", { status: 500 });
		});

		const request = await signedInteraction(keys, {
			type: 3,
			guild_id: DISCORD_GUILD_ID,
			member: { user: { id: DISCORD_USER_ID, username: "applicant" } },
			data: { custom_id: CONNECT_BUTTON_ID },
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, discordEnv(keys), ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			type?: number;
			data?: { content?: string; flags?: number };
		};
		expect(body.type).toBe(4);
		expect(body.data?.flags).toBe(64);
		expect(body.data?.content).toMatch(/\/business\/connect\?token=[0-9a-f]{64}/);
		expect(inserts).toHaveLength(1);
		expect(inserts[0]).toMatchObject({
			discord_user_id: DISCORD_USER_ID,
			discord_username: "applicant",
		});
	});

	it("requires a session to finish the Discord link", async () => {
		const request = new Request("http://example.com/api/discord/connect", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ token: TOKEN }),
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(
			request,
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: "secret-key",
			},
			ctx,
		);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(401);
	});

	it("links Discord to the signed-in account and rejects a reused token", async () => {
		const tokenHash = await sha256Hex(TOKEN);
		let consumed = false;
		let linked = false;
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			if (url.endsWith("/auth/v1/user")) {
				return Response.json({ id: USER_ID });
			}
			if (url.includes("/rest/v1/profiles")) {
				return Response.json([{ username: "applicant", is_banned: false }]);
			}
			if (url.includes("/rest/v1/discord_connect_tokens") && (!init?.method || init.method === "GET")) {
				return Response.json([
					{
						token_hash: tokenHash,
						discord_user_id: DISCORD_USER_ID,
						discord_username: "applicant",
						expires_at: new Date(Date.now() + 60_000).toISOString(),
						consumed_at: consumed ? new Date().toISOString() : null,
					},
				]);
			}
			if (url.includes("/rest/v1/discord_links") && (!init?.method || init.method === "GET")) {
				if (url.includes("discord_user_id=")) {
					return Response.json(
						linked
							? [
									{
										user_id: USER_ID,
										discord_user_id: DISCORD_USER_ID,
										discord_username: "applicant",
										linked_at: new Date().toISOString(),
									},
								]
							: [],
					);
				}
				if (url.includes("user_id=")) {
					return Response.json(
						linked
							? [
									{
										user_id: USER_ID,
										discord_user_id: DISCORD_USER_ID,
										discord_username: "applicant",
										linked_at: new Date().toISOString(),
									},
								]
							: [],
					);
				}
				return Response.json([]);
			}
			if (url.includes("/rest/v1/discord_links") && init?.method === "POST") {
				linked = true;
				return new Response(null, { status: 201 });
			}
			if (url.includes("/rest/v1/discord_connect_tokens") && init?.method === "PATCH") {
				consumed = true;
				return Response.json([{ token_hash: tokenHash }]);
			}
			return new Response(`unexpected ${url}`, { status: 500 });
		});

		const connectEnv = {
			...env,
			SUPABASE_URL: "https://example.supabase.co",
			SUPABASE_PUBLISHABLE_KEY: "publishable-key",
			SUPABASE_SECRET_KEY: "secret-key",
		};
		const first = new Request("http://example.com/api/discord/connect", {
			method: "POST",
			headers: {
				authorization: `Bearer ${SESSION}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ token: TOKEN }),
		});
		const ctx = createExecutionContext();
		const firstResponse = await worker.fetch(first, connectEnv, ctx);
		await waitOnExecutionContext(ctx);
		expect(firstResponse.status).toBe(200);
		expect(await firstResponse.json()).toEqual({
			linked: true,
			discord_username: "applicant",
		});

		const second = new Request("http://example.com/api/discord/connect", {
			method: "POST",
			headers: {
				authorization: `Bearer ${SESSION}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ token: TOKEN }),
		});
		const secondResponse = await worker.fetch(second, connectEnv, ctx);
		expect(secondResponse.status).toBe(200);
		expect(await secondResponse.json()).toEqual({
			linked: true,
			discord_username: "applicant",
		});
	});

	it("rejects a Discord account that is already linked to someone else", async () => {
		const tokenHash = await sha256Hex(TOKEN);
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			if (url.endsWith("/auth/v1/user")) {
				return Response.json({ id: USER_ID });
			}
			if (url.includes("/rest/v1/profiles")) {
				return Response.json([{ username: "applicant", is_banned: false }]);
			}
			if (url.includes("/rest/v1/discord_connect_tokens") && (!init?.method || init.method === "GET")) {
				return Response.json([
					{
						token_hash: tokenHash,
						discord_user_id: DISCORD_USER_ID,
						discord_username: "applicant",
						expires_at: new Date(Date.now() + 60_000).toISOString(),
						consumed_at: null,
					},
				]);
			}
			if (url.includes("/rest/v1/discord_links") && url.includes("discord_user_id=")) {
				return Response.json([
					{
						user_id: "33333333-3333-4333-8333-333333333333",
						discord_user_id: DISCORD_USER_ID,
						discord_username: "applicant",
						linked_at: new Date().toISOString(),
					},
				]);
			}
			if (url.includes("/rest/v1/discord_links") && url.includes("user_id=")) {
				return Response.json([]);
			}
			return new Response(`unexpected ${url}`, { status: 500 });
		});

		const request = new Request("http://example.com/api/discord/connect", {
			method: "POST",
			headers: {
				authorization: `Bearer ${SESSION}`,
				"content-type": "application/json",
			},
			body: JSON.stringify({ token: TOKEN }),
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(
			request,
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: "secret-key",
			},
			ctx,
		);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(409);
	});
});
