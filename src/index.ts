/**
 * LucaScale Worker — contact API, business app shell, presence, team, inbound email.
 * Contact Discord webhook lives only in DISCORD_WEBHOOK_URL (Worker secret / .dev.vars).
 */

import { handleBusiness, handlePublicConfig } from "./business";
import { handleCareersStatus } from "./careers-api";
import { handleJobApply, handleJobApplications } from "./job-applications-api";
import { handleDesktopAccess } from "./desktop-access";
import { handleDesktopHandoff } from "./desktop-handoff";
import { handleDiscordConnect } from "./discord-connect-api";
import { handleDiscordInteractions } from "./discord-interactions";
import { handleInboundEmail } from "./email-to-discord";
import {
	handleJobsEmailApi,
	handleJobsEmailList,
	handleJobsEmailPage,
} from "./jobs-email-api";
import { handlePresence } from "./presence";
import { handleTeam } from "./team";

const MAX_BODY_BYTES = 8_192;
const FIELD_LIMITS = {
	name: 80,
	business: 120,
	email: 160,
	handle: 80,
	message: 2_000,
} as const;

type ContactPayload = {
	name?: unknown;
	business?: unknown;
	email?: unknown;
	handle?: unknown;
	message?: unknown;
	website?: unknown; // honeypot
};

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
			...headers,
		},
	});
}

function isNonEmptyString(value: unknown, max: number): value is string {
	return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

function isOptionalString(value: unknown, max: number): value is string {
	if (value === undefined || value === null || value === "") return true;
	return typeof value === "string" && value.trim().length <= max;
}

function looksLikeEmail(email: string): boolean {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeDiscord(text: string): string {
	return text.replace(/([\\*_`~|])/g, "\\$1");
}

async function handleContact(request: Request, env: Env): Promise<Response> {
	if (request.method === "OPTIONS") {
		return new Response(null, {
			status: 204,
			headers: {
				"access-control-allow-methods": "POST, OPTIONS",
				"access-control-allow-headers": "content-type",
				"access-control-max-age": "86400",
			},
		});
	}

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

	let body: ContactPayload;
	try {
		body = JSON.parse(new TextDecoder().decode(raw)) as ContactPayload;
	} catch {
		return json({ error: "Invalid JSON" }, 400);
	}

	// Honeypot: bots fill hidden "website" field
	if (typeof body.website === "string" && body.website.trim() !== "") {
		return json({ ok: true }, 200);
	}

	if (
		!isNonEmptyString(body.name, FIELD_LIMITS.name) ||
		!isNonEmptyString(body.business, FIELD_LIMITS.business) ||
		!isNonEmptyString(body.email, FIELD_LIMITS.email) ||
		!isNonEmptyString(body.message, FIELD_LIMITS.message) ||
		!isOptionalString(body.handle, FIELD_LIMITS.handle)
	) {
		return json({ error: "Please fill in all required fields correctly." }, 400);
	}

	const name = body.name.trim();
	const business = body.business.trim();
	const email = body.email.trim();
	const handle = typeof body.handle === "string" ? body.handle.trim() : "";
	const message = body.message.trim();

	if (!looksLikeEmail(email)) {
		return json({ error: "Please enter a valid email address." }, 400);
	}

	const webhook = env.DISCORD_WEBHOOK_URL;
	if (!webhook) {
		console.error("DISCORD_WEBHOOK_URL is not configured");
		return json({ error: "Contact is temporarily unavailable." }, 503);
	}

	const embed = {
		title: "New inquiry — lucascale.xyz",
		color: 0x0d9488,
		fields: [
			{ name: "Name", value: escapeDiscord(name), inline: true },
			{ name: "Business", value: escapeDiscord(business), inline: true },
			{ name: "Email", value: escapeDiscord(email), inline: false },
			{
				name: "Instagram / TikTok / X",
				value: handle ? escapeDiscord(handle) : "—",
				inline: false,
			},
			{ name: "Message", value: escapeDiscord(message), inline: false },
		],
		timestamp: new Date().toISOString(),
		footer: { text: "LucaScale contact form" },
	};

	const discordRes = await fetch(webhook, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			username: "LucaScale",
			embeds: [embed],
		}),
	});

	if (!discordRes.ok) {
		const detail = await discordRes.text().catch(() => "");
		console.error("Discord webhook failed", discordRes.status, detail.slice(0, 200));
		return json({ error: "Could not send your message. Please try again." }, 502);
	}

	return json({ ok: true });
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);

		if (url.pathname === "/api/contact") {
			return handleContact(request, env);
		}

		if (url.pathname === "/api/discord/interactions") {
			return handleDiscordInteractions(request, env, ctx);
		}

		if (url.pathname === "/api/discord/connect") {
			return handleDiscordConnect(request, env);
		}

		if (url.pathname === "/api/presence") {
			return handlePresence(request, env);
		}

		if (url.pathname === "/api/team") {
			return handleTeam(request, env);
		}

		if (url.pathname === "/api/desktop-access") {
			return handleDesktopAccess(request, env);
		}

		if (url.pathname === "/api/desktop-handoff") {
			return handleDesktopHandoff(request, env);
		}

		if (url.pathname === "/api/public-config") {
			return handlePublicConfig(request, env);
		}

		if (url.pathname === "/api/careers/status") {
			return handleCareersStatus(request, env);
		}

		if (url.pathname === "/api/jobs/apply") {
			return handleJobApply(request, env);
		}

		if (url.pathname === "/api/jobs/applications") {
			return handleJobApplications(request, env);
		}

		if (url.pathname === "/api/emails/jobs") {
			return handleJobsEmailList(request, env);
		}

		if (url.pathname.startsWith("/api/emails/jobs/")) {
			return handleJobsEmailApi(request, env, url.pathname);
		}

		if (url.pathname.startsWith("/emails/jobs/")) {
			return handleJobsEmailPage(request, env, url.pathname);
		}

		if (url.pathname === "/business" || url.pathname.startsWith("/business/")) {
			return handleBusiness(request, env);
		}

		return new Response("Not Found", { status: 404 });
	},

	async email(message, env): Promise<void> {
		await handleInboundEmail(message, env);
	},
} satisfies ExportedHandler<Env>;
