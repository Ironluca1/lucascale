import { createExecutionContext, env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src";
import { handleInboundEmail } from "../src/email-to-discord";

const MAIL_ID = "22222222-2222-4222-8222-222222222222";

const STAFF_MIME = [
	"From: Bea <bea@example.com>",
	"To: bottin@lucascale.xyz",
	"Subject: Private note",
	"MIME-Version: 1.0",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Please keep this between us.",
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
		PUBLIC_ORIGIN: "https://lucascale.xyz",
		EMAIL_FORWARD_TO: "forward@example.com",
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("removed in-app staff mail", () => {
	it("does not serve personal mailbox routes", async () => {
		const page = await worker.fetch(
			new Request(`http://example.com/emails/mine/${MAIL_ID}`),
			env,
			createExecutionContext(),
		);
		expect(page.status).toBe(404);

		const list = await worker.fetch(
			new Request("http://example.com/api/emails/mine"),
			mailEnv(),
			createExecutionContext(),
		);
		expect(list.status).toBe(404);
	});

	it("treats former staff mailbox addresses as regular inbound mail", async () => {
		const posted: { url: string; body: string }[] = [];
		const forwarded: string[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			posted.push({ url: String(input), body: String(init?.body ?? "") });
			return new Response(null, { status: 204 });
		});

		await handleInboundEmail(
			fakeMessage("bottin@lucascale.xyz", STAFF_MIME, async () => {
				forwarded.push("bottin");
			}),
			mailEnv(),
		);

		const notice = posted.find((item) => item.url.includes("/mail"));
		expect(notice?.body).toContain("Please keep this between us.");
		expect(notice?.body).not.toContain("/emails/mine/");
		expect(forwarded).toEqual(["bottin"]);
	});
});
