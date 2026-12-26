import {
	CONNECT_BUTTON_ID,
	CONNECT_TOKEN_TTL_MS,
	DISCORD_APPLICATION_ID,
	DISCORD_GUILD_ID,
	DISCORD_JOBS_CHANNEL_ID,
	DISCORD_SNOWFLAKE,
	POST_CONNECT_COMMAND,
	connectPageUrl,
	discordConfigured,
} from "./discord-config";
import {
	randomConnectToken,
	sha256Hex,
	verifyDiscordSignature,
} from "./discord-crypto";
import { cleanDiscordUsername, insertConnectToken } from "./discord-store";

const INTERACTION_PING = 1;
const INTERACTION_COMMAND = 2;
const INTERACTION_BUTTON = 3;
const RESPONSE_PONG = 1;
const RESPONSE_MESSAGE = 4;
const FLAG_EPHEMERAL = 64;
const ADMINISTRATOR = 8n;
const MAX_BODY_BYTES = 64_000;

type DiscordUser = {
	id?: unknown;
	username?: unknown;
	global_name?: unknown;
};

type DiscordInteraction = {
	type?: unknown;
	guild_id?: unknown;
	member?: { user?: DiscordUser; permissions?: unknown };
	user?: DiscordUser;
	data?: { custom_id?: unknown; name?: unknown };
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

function ephemeral(content: string): Response {
	return json({
		type: RESPONSE_MESSAGE,
		data: { content, flags: FLAG_EPHEMERAL },
	});
}

function discordUser(interaction: DiscordInteraction): { id: string; username: string } | null {
	const user = interaction.member?.user ?? interaction.user;
	const id = typeof user?.id === "string" ? user.id : "";
	if (!DISCORD_SNOWFLAKE.test(id)) return null;
	const username =
		typeof user?.username === "string"
			? user.username
			: typeof user?.global_name === "string"
				? user.global_name
				: "";
	return { id, username: cleanDiscordUsername(username) };
}

function isAdministrator(interaction: DiscordInteraction): boolean {
	const raw = interaction.member?.permissions;
	if (typeof raw !== "string" || !/^[0-9]+$/.test(raw)) return false;
	try {
		return (BigInt(raw) & ADMINISTRATOR) === ADMINISTRATOR;
	} catch {
		return false;
	}
}

async function registerPostConnectCommand(env: Env): Promise<void> {
	if (!env.DISCORD_BOT_TOKEN) return;
	const res = await fetch(
		`https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/guilds/${DISCORD_GUILD_ID}/commands`,
		{
			method: "PUT",
			headers: {
				authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
				"content-type": "application/json",
				"user-agent": "lucascale-worker",
			},
			body: JSON.stringify([
				{
					name: POST_CONNECT_COMMAND,
					description: "Post the Connect account button in the jobs channel",
					type: 1,
					default_member_permissions: "8",
				},
			]),
		},
	);
	if (!res.ok) {
		console.error("discord command register failed", res.status);
	}
}

async function postConnectMessage(env: Env): Promise<boolean> {
	if (!env.DISCORD_BOT_TOKEN) return false;
	const res = await fetch(
		`https://discord.com/api/v10/channels/${DISCORD_JOBS_CHANNEL_ID}/messages`,
		{
			method: "POST",
			headers: {
				authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
				"content-type": "application/json",
				"user-agent": "lucascale-worker",
			},
			body: JSON.stringify({
				embeds: [
					{
						title: "Connect your LucaScale account",
						description:
							"Press **Connect account**. You will get a private link to create or sign in to a business account. Your Discord account is linked automatically.",
						color: 0xff4c1c,
						footer: { text: "LucaScale" },
					},
				],
				components: [
					{
						type: 1,
						components: [
							{
								type: 2,
								style: 1,
								label: "Connect account",
								custom_id: CONNECT_BUTTON_ID,
							},
						],
					},
				],
			}),
		},
	);
	if (!res.ok) {
		console.error("discord connect message failed", res.status);
		return false;
	}
	return true;
}

async function issueConnectLink(
	request: Request,
	env: Env,
	user: { id: string; username: string },
): Promise<Response> {
	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
		return ephemeral("Connect is temporarily unavailable.");
	}
	const token = randomConnectToken();
	const stored = await insertConnectToken(env, {
		token_hash: await sha256Hex(token),
		discord_user_id: user.id,
		discord_username: user.username,
		expires_at: new Date(Date.now() + CONNECT_TOKEN_TTL_MS).toISOString(),
	});
	if (!stored) {
		return ephemeral("Connect is temporarily unavailable.");
	}
	const origin = new URL(request.url).origin;
	return ephemeral(
		`Open this private link to connect your LucaScale account. It expires in 20 minutes.\n${connectPageUrl(origin, token)}`,
	);
}

export async function handleDiscordInteractions(
	request: Request,
	env: Env,
	ctx: ExecutionContext,
): Promise<Response> {
	if (request.method !== "POST") {
		return json({ error: "Method not allowed" }, 405);
	}
	if (!discordConfigured(env) || !env.DISCORD_PUBLIC_KEY) {
		return json({ error: "Discord is not configured." }, 503);
	}

	const signature = request.headers.get("X-Signature-Ed25519") ?? "";
	const timestamp = request.headers.get("X-Signature-Timestamp") ?? "";
	const raw = await request.arrayBuffer();
	if (raw.byteLength === 0 || raw.byteLength > MAX_BODY_BYTES) {
		return json({ error: "Invalid payload size" }, 413);
	}
	const body = new TextDecoder().decode(raw);
	const valid = await verifyDiscordSignature(
		env.DISCORD_PUBLIC_KEY,
		signature,
		timestamp,
		body,
	);
	if (!valid) {
		return json({ error: "Invalid signature" }, 401);
	}

	let interaction: DiscordInteraction;
	try {
		interaction = JSON.parse(body) as DiscordInteraction;
	} catch {
		return json({ error: "Invalid JSON" }, 400);
	}

	if (interaction.type === INTERACTION_PING) {
		ctx.waitUntil(registerPostConnectCommand(env));
		return json({ type: RESPONSE_PONG });
	}

	if (interaction.guild_id !== DISCORD_GUILD_ID) {
		return ephemeral("This action only works in the LucaScale server.");
	}

	if (interaction.type === INTERACTION_COMMAND) {
		if (interaction.data?.name !== POST_CONNECT_COMMAND) {
			return ephemeral("Unknown command.");
		}
		if (!isAdministrator(interaction)) {
			return ephemeral("Only administrators can post the connect button.");
		}
		const posted = await postConnectMessage(env);
		return ephemeral(
			posted
				? "Posted the Connect account button in the jobs channel."
				: "Could not post the connect button.",
		);
	}

	if (interaction.type === INTERACTION_BUTTON) {
		if (interaction.data?.custom_id !== CONNECT_BUTTON_ID) {
			return ephemeral("Unknown button.");
		}
		const user = discordUser(interaction);
		if (!user) {
			return ephemeral("Could not read your Discord account.");
		}
		return issueConnectLink(request, env, user);
	}

	return ephemeral("Unsupported interaction.");
}
