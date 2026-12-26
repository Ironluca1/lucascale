import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "cloudflare:test";
import { handleInboundEmail } from "../src/email-to-discord";

const PERSONAL_MIME = [
	"From: Bea <bea@example.com>",
	"To: Luca Bottin <luca.bottin@lucascale.xyz>",
	"Cc: Team <team@example.com>",
	"Reply-To: Bea <bea@example.com>",
	"Subject: Contract draft",
	"Date: Fri, 25 Dec 2026 12:00:00 +0000",
	"Message-ID: <contract-1@example.com>",
	"MIME-Version: 1.0",
	'Content-Type: multipart/mixed; boundary="b"',
	"",
	"--b",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Please review the attached contract.",
	"--b",
	'Content-Type: application/pdf; name="contract.pdf"',
	'Content-Disposition: attachment; filename="contract.pdf"',
	"Content-Transfer-Encoding: base64",
	"",
	"JVBERi0xLjQK",
	"--b--",
	"",
].join("\r\n");

const TRAEBING_MIME = [
	"From: Bea <bea@example.com>",
	"To: luca.treabing@lucascale.xyz",
	"Subject: Hello Luca",
	"MIME-Version: 1.0",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Can we talk tomorrow?",
	"",
].join("\r\n");

function fakeMessage(
	to: string,
	raw: string,
	forward: () => Promise<void> = async () => undefined,
): ForwardableEmailMessage {
	return {
		from: "sender@example.com",
		to,
		raw: new Response(raw).body!,
		headers: new Headers(),
		rawSize: raw.length,
		forward,
		reply: async () => undefined,
		setReject: () => undefined,
	} as unknown as ForwardableEmailMessage;
}

function mailEnv() {
	return {
		...env,
		DISCORD_JOBS_WEBHOOK_URL: "https://discord.example/jobs",
		DISCORD_EMAIL_WEBHOOK_URL: "https://discord.example/mail",
		DISCORD_TRAEBING_WEBHOOK_URL: "https://discord.example/traebing",
		DISCORD_BOTTIN_WEBHOOK_URL: "https://discord.example/bottin",
		PUBLIC_ORIGIN: "https://lucascale.xyz",
		EMAIL_FORWARD_TO: "forward@example.com",
	};
}

async function readPosted(init?: RequestInit): Promise<{
	json: string;
	filenames: string[];
}> {
	const body = init?.body;
	if (body instanceof FormData) {
		const filenames: string[] = [];
		for (const [, value] of body.entries()) {
			if (value instanceof File) filenames.push(value.name);
		}
		return { json: String(body.get("payload_json") ?? ""), filenames };
	}
	return { json: String(body ?? ""), filenames: [] };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("personal inbound mail", () => {
	it("posts Bottin mail with headers, body, attachments and the original file", async () => {
		const posted: { url: string; json: string; filenames: string[] }[] = [];
		const forwarded: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			posted.push({ url: String(input), ...(await readPosted(init)) });
			return new Response(null, { status: 204 });
		});

		await handleInboundEmail(
			fakeMessage("luca.bottin@lucascale.xyz", PERSONAL_MIME, async () => {
				forwarded.push("bottin");
			}),
			mailEnv(),
		);

		expect(posted).toHaveLength(1);
		expect(posted[0]?.url).toContain("/bottin");
		expect(posted[0]?.url).not.toContain("/mail");
		expect(posted[0]?.json).toContain("Please review the attached contract.");
		expect(posted[0]?.json).toContain("team@example.com");
		expect(posted[0]?.json).toContain("contract-1@example.com");
		expect(posted[0]?.json).toContain("Luca Bottin");
		expect(posted[0]?.filenames).toEqual(["contract.pdf", "message.eml"]);
		expect(forwarded).toEqual(["bottin"]);
	});

	it("posts Traebing mail to the Traebing webhook", async () => {
		const posted: { url: string; json: string; filenames: string[] }[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			posted.push({ url: String(input), ...(await readPosted(init)) });
			return new Response(null, { status: 204 });
		});

		await handleInboundEmail(
			fakeMessage("luca.treabing@lucascale.xyz", TRAEBING_MIME),
			mailEnv(),
		);

		expect(posted[0]?.url).toContain("/traebing");
		expect(posted[0]?.json).toContain("Can we talk tomorrow?");
		expect(posted[0]?.filenames).toEqual(["message.eml"]);
	});
});
