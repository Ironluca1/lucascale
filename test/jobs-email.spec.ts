import { createExecutionContext, env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src";
import { handleInboundEmail } from "../src/email-to-discord";
import {
	jobsAutoReplyText,
	shouldSkipJobsAutoReply,
} from "../src/jobs-auto-reply";
import {
	isJobsEmailId,
	jobsViewerUrl,
	parseJobsApiPath,
	parseJobsViewerPath,
	safeJobsReturnPath,
} from "../src/jobs-email-paths";
import { readJobsAttachment, readJobsEmail } from "../src/jobs-email-store";

const STAFF_ID = "11111111-1111-4111-8111-111111111111";
const MAIL_ID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "a".repeat(32);

const JOBS_MIME = [
	"From: Ada Lovelace <ada@example.com>",
	"To: jobs@lucascale.xyz",
	"Subject: Application for editor",
	"MIME-Version: 1.0",
	'Content-Type: multipart/mixed; boundary="b"',
	"",
	"--b",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Please find my CV attached.",
	"--b",
	'Content-Type: application/pdf; name="cv.pdf"',
	'Content-Disposition: attachment; filename="cv.pdf"',
	"Content-Transfer-Encoding: base64",
	"",
	"JVBERi0xLjQK",
	"--b--",
	"",
].join("\r\n");

const OTHER_MIME = [
	"From: Bea <bea@example.com>",
	"To: hello@lucascale.xyz",
	"Subject: Hello",
	"MIME-Version: 1.0",
	"Content-Type: text/plain; charset=utf-8",
	"",
	"Just saying hi.",
	"",
].join("\r\n");

function fakeMessage(
	to: string,
	raw: string,
	options: { from?: string; headers?: HeadersInit } = {},
): ForwardableEmailMessage {
	return {
		from: options.from ?? "sender@example.com",
		to,
		raw: new Response(raw).body!,
		headers: new Headers(options.headers),
		rawSize: raw.length,
		forward: async () => undefined,
		reply: async () => undefined,
		setReject: () => undefined,
	} as unknown as ForwardableEmailMessage;
}

function staffEnv(overrides: Record<string, unknown> = {}) {
	return {
		...env,
		SUPABASE_URL: "https://example.supabase.co",
		SUPABASE_PUBLISHABLE_KEY: "publishable-key",
		SUPABASE_SECRET_KEY: "secret-key",
		DISCORD_JOBS_WEBHOOK_URL: "https://discord.example/jobs",
		DISCORD_EMAIL_WEBHOOK_URL: "https://discord.example/mail",
		PUBLIC_ORIGIN: "https://lucascale.xyz",
		EMAIL: {
			send: async () => ({ messageId: "test-reply" }),
		},
		...overrides,
	};
}

function mockProfile(options: { staff?: boolean; ironluca?: boolean }) {
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = String(input);
		if (url.endsWith("/auth/v1/user")) {
			return Response.json({ id: STAFF_ID });
		}
		if (url.includes("/rest/v1/profiles")) {
			return Response.json([
				{
					is_staff: options.staff ?? false,
					is_ironluca: options.ironluca ?? false,
					is_banned: false,
				},
			]);
		}
		return new Response("unexpected", { status: 500 });
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("jobs email paths", () => {
	it("accepts UUID viewer paths and rejects everything else", () => {
		expect(isJobsEmailId(MAIL_ID)).toBe(true);
		expect(parseJobsViewerPath(`/emails/jobs/${MAIL_ID}`)).toBe(MAIL_ID);
		expect(parseJobsViewerPath("/emails/jobs/not-a-uuid")).toBeNull();
		expect(parseJobsApiPath(`/api/emails/jobs/${MAIL_ID}`)).toEqual({
			id: MAIL_ID,
			attachmentIndex: null,
		});
		expect(parseJobsApiPath(`/api/emails/jobs/${MAIL_ID}/attachments/0`)).toEqual({
			id: MAIL_ID,
			attachmentIndex: 0,
		});
		expect(safeJobsReturnPath(`/emails/jobs/${MAIL_ID}`)).toBe(
			`/emails/jobs/${MAIL_ID}`,
		);
		expect(safeJobsReturnPath("https://evil.example/emails/jobs/" + MAIL_ID)).toBeNull();
		expect(safeJobsReturnPath("/business/inbox")).toBeNull();
		expect(jobsViewerUrl("https://lucascale.xyz/", MAIL_ID)).toBe(
			`https://lucascale.xyz/emails/jobs/${MAIL_ID}`,
		);
	});
});

describe("jobs email viewer access", () => {
	it("serves the viewer shell for a valid jobs mail URL", async () => {
		const response = await worker.fetch(
			new Request(`http://example.com/emails/jobs/${MAIL_ID}`),
			env,
			createExecutionContext(),
		);
		expect(response.status).toBe(200);
		expect(response.headers.get("x-robots-tag")).toContain("noindex");
		const html = await response.text();
		expect(html).toContain("Jobs inbox");
		expect(html).toContain("Keep this job ID private");
	});

	it("returns 404 for an invalid jobs mail URL", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/emails/jobs/not-a-uuid"),
			env,
			createExecutionContext(),
		);
		expect(response.status).toBe(404);
	});

	it("rejects API reads without a token", async () => {
		const response = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`),
			staffEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(401);
	});

	it("rejects the jobs mail list without a token", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/api/emails/jobs"),
			staffEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(401);
	});

	it("rejects API reads for signed-in users who are not the owner", async () => {
		mockProfile({ staff: false, ironluca: false });

		const response = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(403);

		const list = await worker.fetch(
			new Request("http://example.com/api/emails/jobs", {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(list.status).toBe(403);
	});

	it("rejects jobs mail for staff accounts that are not the owner", async () => {
		mockProfile({ staff: true, ironluca: false });

		const response = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(403);

		const list = await worker.fetch(
			new Request("http://example.com/api/emails/jobs", {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(list.status).toBe(403);
	});

	it("lets the owner read a stored jobs mail and download its attachment", async () => {
		await env.EMAILS.put(
			`jobs/${MAIL_ID}/meta.json`,
			JSON.stringify({
				id: MAIL_ID,
				to: "jobs@lucascale.xyz",
				fromEnvelope: "ada@example.com",
				fromHeader: "Ada Lovelace ada@example.com",
				subject: "Application for editor",
				date: "2026-12-23T10:00:00.000Z",
				text: "Please find my CV attached.",
				html: null,
				attachments: [
					{
						index: 0,
						filename: "cv.pdf",
						mimeType: "application/pdf",
						size: 9,
						contentId: null,
						inline: false,
					},
				],
			}),
		);
		await env.EMAILS.put(`jobs/${MAIL_ID}/attachments/0`, "PDF-BYTES", {
			metadata: { filename: "cv.pdf", mimeType: "application/pdf" },
		});

		mockProfile({ staff: false, ironluca: true });

		const mail = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(mail.status).toBe(200);
		const body = (await mail.json()) as { subject?: string; status?: string };
		expect(body.subject).toBe("Application for editor");
		expect(body.status).toBe("received");

		const file = await worker.fetch(
			new Request(
				`http://example.com/api/emails/jobs/${MAIL_ID}/attachments/0`,
				{ headers: { authorization: `Bearer ${TOKEN}` } },
			),
			staffEnv(),
			createExecutionContext(),
		);
		expect(file.status).toBe(200);
		expect(file.headers.get("content-type")).toBe("application/pdf");
		expect(new TextDecoder().decode(await file.arrayBuffer())).toBe("PDF-BYTES");

		const list = await worker.fetch(
			new Request("http://example.com/api/emails/jobs", {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(list.status).toBe(200);
		const listed = (await list.json()) as {
			emails?: { id?: string; subject?: string; status?: string }[];
		};
		expect(listed.emails?.some((mail) => mail.id === MAIL_ID)).toBe(true);
		expect(listed.emails?.some((mail) => mail.subject === "Application for editor")).toBe(
			true,
		);
		expect(listed.emails?.find((mail) => mail.id === MAIL_ID)?.status).toBe("received");
	});
});

describe("jobs inbound storage", () => {
	it("stores jobs mail, adds a viewer link, and leaves other inboxes unstored", async () => {
		const posted: { url: string; body: string }[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			posted.push({ url: String(input), body: String(init?.body ?? "") });
			return new Response(null, { status: 204 });
		});

		const sent: { to?: string; subject?: string; text?: string }[] = [];
		const jobsEnv = staffEnv({
			EMAIL: {
				send: async (message: { to?: string; subject?: string; text?: string }) => {
					sent.push(message);
					return { messageId: "reply-1" };
				},
			},
		});
		await handleInboundEmail(
			fakeMessage("jobs@lucascale.xyz", JOBS_MIME),
			jobsEnv,
		);
		await handleInboundEmail(
			fakeMessage("hello@lucascale.xyz", OTHER_MIME),
			jobsEnv,
		);

		const jobsPost = posted.find((item) => item.url.includes("/jobs"));
		const otherPost = posted.find((item) => item.url.includes("/mail"));
		expect(jobsPost?.body).toContain("https://lucascale.xyz/emails/jobs/");
		expect(jobsPost?.body).toContain("View full email");
		expect(otherPost?.body).not.toContain("/emails/jobs/");

		const storedId =
			jobsPost?.body.match(
				/https:\/\/lucascale\.xyz\/emails\/jobs\/([0-9a-f-]{36})/,
			)?.[1] ?? "";
		expect(storedId).toMatch(
			/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
		);
		const record = await readJobsEmail(env, storedId);
		expect(record?.subject).toBe("Application for editor");
		expect(record?.status).toBe("received");
		expect(record?.attachments[0]?.filename).toBe("cv.pdf");
		const attachment = await readJobsAttachment(env, storedId, 0);
		expect(attachment?.filename).toBe("cv.pdf");
		expect(attachment?.bytes.byteLength).toBeGreaterThan(0);
		expect(sent).toHaveLength(1);
		expect(sent[0]?.to).toBe("sender@example.com");
		expect(sent[0]?.subject).toBe("We received your application");
		expect(sent[0]?.text).toContain(storedId);
		expect(sent[0]?.text).toContain("Please keep this ID private");
		expect(sent[0]?.text).toContain("https://lucascale.xyz/careers");
	});

	it("does not auto-reply to loop mail or other inboxes", async () => {
		const sent: unknown[] = [];
		vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
			return new Response(null, { status: 204 });
		});
		const jobsEnv = staffEnv({
			EMAIL: {
				send: async (message: unknown) => {
					sent.push(message);
					return { messageId: "reply-skip" };
				},
			},
		});

		await handleInboundEmail(
			fakeMessage("jobs@lucascale.xyz", JOBS_MIME, {
				headers: { "Auto-Submitted": "auto-replied" },
			}),
			jobsEnv,
		);
		await handleInboundEmail(
			fakeMessage("jobs@lucascale.xyz", JOBS_MIME, {
				from: "jobs@lucascale.xyz",
			}),
			jobsEnv,
		);
		await handleInboundEmail(
			fakeMessage("hello@lucascale.xyz", OTHER_MIME),
			jobsEnv,
		);

		expect(sent).toHaveLength(0);
		expect(shouldSkipJobsAutoReply({
			from: "mailer-daemon@example.com",
			headers: new Headers(),
		})).toBe(true);
		expect(jobsAutoReplyText(MAIL_ID)).toContain(MAIL_ID);
	});
});

describe("careers status lookup", () => {
	it("returns only the status for a stored job ID", async () => {
		await env.EMAILS.put(
			`jobs/${MAIL_ID}/meta.json`,
			JSON.stringify({
				id: MAIL_ID,
				to: "jobs@lucascale.xyz",
				fromEnvelope: "ada@example.com",
				fromHeader: "Ada Lovelace ada@example.com",
				subject: "Application for editor",
				date: "2026-12-23T10:00:00.000Z",
				text: "Please find my CV attached.",
				html: null,
				attachments: [],
			}),
		);

		const found = await worker.fetch(
			new Request("http://example.com/api/careers/status", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.9",
				},
				body: JSON.stringify({ id: MAIL_ID }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(found.status).toBe(200);
		const body = (await found.json()) as Record<string, unknown>;
		expect(body).toEqual({ status: "received" });
		expect(JSON.stringify(body)).not.toContain("Application for editor");
		expect(JSON.stringify(body)).not.toContain("ada@example.com");

		const missing = await worker.fetch(
			new Request("http://example.com/api/careers/status", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.10",
				},
				body: JSON.stringify({ id: "33333333-3333-4333-8333-333333333333" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		const invalid = await worker.fetch(
			new Request("http://example.com/api/careers/status", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.11",
				},
				body: JSON.stringify({ id: "not-a-uuid" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(missing.status).toBe(404);
		expect(invalid.status).toBe(404);
		expect(await missing.json()).toEqual({ error: "That job ID was not found." });
		expect(await invalid.json()).toEqual({ error: "That job ID was not found." });
	});
});

describe("owner jobs status updates", () => {
	it("lets the owner change status and rejects everyone else", async () => {
		await env.EMAILS.put(
			`jobs/${MAIL_ID}/meta.json`,
			JSON.stringify({
				id: MAIL_ID,
				to: "jobs@lucascale.xyz",
				fromEnvelope: "ada@example.com",
				fromHeader: "Ada Lovelace ada@example.com",
				subject: "Application for editor",
				date: "2026-12-23T10:00:00.000Z",
				text: "Please find my CV attached.",
				html: null,
				attachments: [],
				status: "received",
			}),
		);

		const unsigned = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ status: "in_review" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(unsigned.status).toBe(401);

		mockProfile({ staff: false, ironluca: false });
		const outsider = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				method: "PATCH",
				headers: {
					authorization: `Bearer ${TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ status: "in_review" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(outsider.status).toBe(403);

		mockProfile({ staff: true, ironluca: false });
		const staff = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				method: "PATCH",
				headers: {
					authorization: `Bearer ${TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ status: "in_review" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(staff.status).toBe(403);

		mockProfile({ staff: false, ironluca: true });
		const updated = await worker.fetch(
			new Request(`http://example.com/api/emails/jobs/${MAIL_ID}`, {
				method: "PATCH",
				headers: {
					authorization: `Bearer ${TOKEN}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ status: "in_review" }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(updated.status).toBe(200);
		expect(await updated.json()).toEqual({ id: MAIL_ID, status: "in_review" });

		const lookup = await worker.fetch(
			new Request("http://example.com/api/careers/status", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					"cf-connecting-ip": "203.0.113.20",
				},
				body: JSON.stringify({ id: MAIL_ID }),
			}),
			staffEnv(),
			createExecutionContext(),
		);
		expect(await lookup.json()).toEqual({ status: "in_review" });
	});
});
