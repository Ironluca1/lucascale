import { createExecutionContext, env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const DISCORD_USER_ID = "222222222222222222";
const TOKEN = "a".repeat(32);
const WEBHOOK = "https://discord.example/applications";

const PDF_BYTES = new TextEncoder().encode("%PDF-1.4\n%EOF\n");

type ApplicationRow = {
	id: string;
	user_id: string;
	job_slug: string;
	job_title: string;
	full_name: string;
	email: string;
	phone: string;
	links: string;
	cover_letter: string;
	username: string;
	discord_user_id: string;
	discord_username: string;
	posted: boolean;
	created_at: string;
};

type FileRow = {
	application_id: string;
	file_index: number;
	filename: string;
	mime_type: string;
	size_bytes: number;
	kind: "cv" | "extra";
	storage_path: string;
};

function applyEnv(overrides: Record<string, unknown> = {}) {
	return {
		...env,
		SUPABASE_URL: "https://example.supabase.co",
		SUPABASE_PUBLISHABLE_KEY: "publishable-key",
		SUPABASE_SECRET_KEY: "secret-key",
		DISCORD_APPLICATIONS_WEBHOOK_URL: WEBHOOK,
		...overrides,
	};
}

function pdfFile(name = "cv.pdf"): File {
	return new File([PDF_BYTES], name, { type: "application/pdf" });
}

function applyForm(overrides: Record<string, string | File> = {}): FormData {
	const form = new FormData();
	form.set("slug", "design");
	form.set("fullName", "Ada Lovelace");
	form.set("phone", "");
	form.set("links", "https://example.com/work");
	form.set("coverLetter", "I design campaign visuals and can start with a short brief.");
	form.set("cv", pdfFile());
	for (const [key, value] of Object.entries(overrides)) {
		form.set(key, value);
	}
	return form;
}

function mockApplicant(options: { linked?: boolean; banned?: boolean } = {}) {
	const linked = options.linked ?? true;
	const applications: ApplicationRow[] = [];
	const files: FileRow[] = [];
	const objects = new Map<string, ArrayBuffer>();

	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = String(input);
		const method = (init?.method ?? "GET").toUpperCase();
		if (url.endsWith("/auth/v1/user")) {
			return Response.json({ id: USER_ID, email: "ada@example.com" });
		}
		if (url.includes("/rest/v1/profiles")) {
			return Response.json([
				{
					username: "ada",
					nickname: "Ada",
					is_banned: Boolean(options.banned),
				},
			]);
		}
		if (url.includes("/rest/v1/discord_links")) {
			if (!linked) return Response.json([]);
			return Response.json([
				{
					user_id: USER_ID,
					discord_user_id: DISCORD_USER_ID,
					discord_username: "ada.design",
					linked_at: "2026-12-24T00:00:00.000Z",
				},
			]);
		}
		if (url.includes("/storage/v1/object/job-applications/")) {
			const path = (url.split("/storage/v1/object/job-applications/")[1] ?? "")
				.split("/")
				.map((segment) => decodeURIComponent(segment))
				.join("/");
			if (method === "POST") {
				const body = init?.body;
				const bytes =
					body instanceof ArrayBuffer
						? body
						: body instanceof Uint8Array
							? body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)
							: await new Response(body as BodyInit).arrayBuffer();
				objects.set(path, bytes);
				return new Response(null, { status: 200 });
			}
			const stored = objects.get(path);
			if (!stored) return new Response("missing", { status: 404 });
			return new Response(stored, { status: 200 });
		}
		if (url.includes("/rest/v1/job_applications")) {
			const parsed = new URL(url);
			if (method === "POST") {
				const row = JSON.parse(String(init?.body)) as ApplicationRow;
				if (applications.some((item) => item.user_id === row.user_id && item.job_slug === row.job_slug)) {
					return new Response("duplicate", { status: 409 });
				}
				applications.push(row);
				return Response.json([row]);
			}
			if (method === "PATCH") {
				const id = parsed.searchParams.get("id")?.replace(/^eq\./, "");
				const patch = JSON.parse(String(init?.body)) as { posted?: boolean };
				const row = applications.find((item) => item.id === id);
				if (row && typeof patch.posted === "boolean") row.posted = patch.posted;
				return new Response(null, { status: 204 });
			}
			let rows = applications.slice();
			const id = parsed.searchParams.get("id")?.replace(/^eq\./, "");
			const userId = parsed.searchParams.get("user_id")?.replace(/^eq\./, "");
			const slug = parsed.searchParams.get("job_slug")?.replace(/^eq\./, "");
			const posted = parsed.searchParams.get("posted")?.replace(/^eq\./, "");
			if (id) rows = rows.filter((row) => row.id === id);
			if (userId) rows = rows.filter((row) => row.user_id === userId);
			if (slug) rows = rows.filter((row) => row.job_slug === slug);
			if (posted) rows = rows.filter((row) => String(row.posted) === posted);
			return Response.json(rows);
		}
		if (url.includes("/rest/v1/job_application_files")) {
			if (method === "POST") {
				const rows = JSON.parse(String(init?.body)) as FileRow[];
				files.push(...rows);
				return new Response(null, { status: 201 });
			}
			const parsed = new URL(url);
			const applicationId = parsed.searchParams.get("application_id")?.replace(/^eq\./, "");
			return Response.json(files.filter((file) => file.application_id === applicationId));
		}
		if (url === WEBHOOK) {
			return new Response(null, { status: 204 });
		}
		return new Response(`unexpected ${url} ${method}`, { status: 500 });
	});
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("job applications", () => {
	it("rejects apply without a session", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				body: applyForm(),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(401);
	});

	it("rejects apply when Discord is not linked", async () => {
		mockApplicant({ linked: false });
		const response = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm(),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(403);
		const body = (await response.json()) as { error?: string };
		expect(body.error).toBe("Connect Discord before you apply.");
	});

	it("rejects an unknown job slug", async () => {
		mockApplicant();
		const response = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm({ slug: "not-a-job" }),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(400);
		const body = (await response.json()) as { error?: string };
		expect(body.error).toBe("That job is not open.");
	});

	it("posts Discord name, mention, and CV for a linked applicant", async () => {
		mockApplicant();
		const response = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm(),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(response.status).toBe(200);
		const body = (await response.json()) as {
			ok?: boolean;
			application?: { slug?: string };
		};
		expect(body.ok).toBe(true);
		expect(body.application?.slug).toBe("design");

		const webhookCall = vi.mocked(fetch).mock.calls.find(([input]) => String(input) === WEBHOOK);
		expect(webhookCall).toBeTruthy();
		const payloadBody = webhookCall?.[1]?.body;
		expect(payloadBody).toBeInstanceOf(FormData);
		const posted = payloadBody as FormData;
		const raw = posted.get("payload_json");
		expect(typeof raw).toBe("string");
		const payload = JSON.parse(String(raw)) as {
			content?: string;
			embeds?: { fields?: { name: string; value: string }[] }[];
		};
		expect(payload.content).toBe(`<@${DISCORD_USER_ID}>`);
		const fields = payload.embeds?.[0]?.fields ?? [];
		expect(fields).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ name: "Discord", value: "ada.design" }),
				expect.objectContaining({ name: "Discord ID", value: DISCORD_USER_ID }),
			]),
		);
		const cv = posted.get("files[0]");
		expect(cv).toBeInstanceOf(File);
		expect((cv as File).name).toBe("cv.pdf");

		const kvWrites = vi.mocked(fetch).mock.calls.filter(([input]) =>
			String(input).includes("job-apply/"),
		);
		expect(kvWrites).toHaveLength(0);
	});

	it("lists the applicant's submitted jobs", async () => {
		mockApplicant();
		const apply = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm({ slug: "web-design" }),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(apply.status).toBe(200);

		const list = await worker.fetch(
			new Request("http://example.com/api/jobs/applications", {
				headers: { authorization: `Bearer ${TOKEN}` },
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(list.status).toBe(200);
		const body = (await list.json()) as {
			applications?: { slug: string; title: string }[];
		};
		expect(body.applications).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ slug: "web-design", title: "Web design" }),
			]),
		);
	});

	it("rejects a second application for the same job", async () => {
		mockApplicant();
		const first = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm({ slug: "development" }),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(first.status).toBe(200);

		const second = await worker.fetch(
			new Request("http://example.com/api/jobs/apply", {
				method: "POST",
				headers: { authorization: `Bearer ${TOKEN}` },
				body: applyForm({ slug: "development" }),
			}),
			applyEnv(),
			createExecutionContext(),
		);
		expect(second.status).toBe(409);
	});
});
