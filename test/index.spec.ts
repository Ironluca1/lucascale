import {
	env,
	createExecutionContext,
	waitOnExecutionContext,
	SELF,
} from "cloudflare:test";
import { describe, it, expect, vi } from "vitest";
import worker from "../src";
import { businessAssetRequest } from "../src/business";
import { deviceLabel } from "../src/presence";
import { isWorking } from "../src/team";

describe("LucaScale worker", () => {
	it("returns 404 for unknown paths", async () => {
		const request = new Request("http://example.com/nope");
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, env, ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(404);
	});

	it("rejects contact without required fields", async () => {
		const request = new Request("http://example.com/api/contact", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ name: "Ada" }),
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, env, ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(400);
		const body = (await response.json()) as { error?: string };
		expect(body.error).toBeTruthy();
	});

	it("accepts honeypot submissions without calling Discord", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch");
		const request = new Request("http://example.com/api/contact", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				name: "Bot",
				business: "Spam Co",
				email: "bot@example.com",
				message: "hello",
				website: "https://spam.example",
			}),
		});
		const ctx = createExecutionContext();
		const response = await worker.fetch(request, env, ctx);
		await waitOnExecutionContext(ctx);
		expect(response.status).toBe(200);
		expect(fetchSpy).not.toHaveBeenCalled();
		fetchSpy.mockRestore();
	});

	it("contact route responds on OPTIONS", async () => {
		const response = await SELF.fetch("http://example.com/api/contact", {
			method: "OPTIONS",
		});
		expect(response.status).toBe(204);
	});

	it("rejects presence without a token", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/api/presence", { method: "POST" }),
			env,
			createExecutionContext(),
		);
		expect(response.status).toBe(401);
	});

	it("rejects presence when Supabase is not configured", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/api/presence", {
				method: "POST",
				headers: { authorization: `Bearer ${"a".repeat(32)}` },
			}),
			{ ...env, SUPABASE_URL: "", SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_SECRET_KEY: "" },
			createExecutionContext(),
		);
		expect(response.status).toBe(503);
	});

	it("records the Cloudflare IP, not a body field", async () => {
		const secret = "super-secret-value";
		const calls: { url: string; init?: RequestInit }[] = [];
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			calls.push({ url, init });
			if (url.endsWith("/auth/v1/user")) {
				return new Response(
					JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			}
			return new Response(null, { status: 201 });
		});

		const response = await worker.fetch(
			new Request("http://example.com/api/presence", {
				method: "POST",
				headers: {
					authorization: `Bearer ${"b".repeat(40)}`,
					"cf-connecting-ip": "198.51.100.20",
					"cf-ipcountry": "DE",
					"user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0",
					"content-type": "application/json",
				},
				body: JSON.stringify({ ip: "203.0.113.9" }),
			}),
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: secret,
			},
			createExecutionContext(),
		);

		expect(response.status).toBe(200);
		const sessionCall = calls.find((call) => call.url.includes("/rest/v1/user_sessions"));
		expect(sessionCall).toBeTruthy();
		const body = String(sessionCall?.init?.body ?? "");
		expect(body).toContain("198.51.100.20");
		expect(body).not.toContain("203.0.113.9");
		expect(body).toContain("Chrome on Windows");
		expect(body).toContain("\"country\":\"DE\"");
		const headers = new Headers(sessionCall?.init?.headers);
		expect(headers.get("apikey")).toBe(secret);
		expect(headers.get("user-agent")).toBe("lucascale-worker");
		fetchSpy.mockRestore();
	});

	it("does not expose the service key", async () => {
		const response = await worker.fetch(
			new Request("http://example.com/api/public-config"),
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: "super-secret-value",
				TURNSTILE_SITE_KEY: "turnstile-site",
			},
			createExecutionContext(),
		);
		const text = await response.text();
		expect(response.status).toBe(200);
		expect(text).toContain("publishable-key");
		expect(text).toContain("turnstile-site");
		expect(text).not.toContain("super-secret-value");
	});

	it("serves the business shell for client routes", () => {
		const request = businessAssetRequest(new Request("http://example.com/business/inbox/abc"));
		expect(new URL(request.url).pathname).toBe("/business/index.html");
		expect(request.method).toBe("GET");
	});

	it("keeps hashed business assets", () => {
		const request = businessAssetRequest(
			new Request("http://example.com/business/assets/index-abc.js"),
		);
		expect(new URL(request.url).pathname).toBe("/business/assets/index-abc.js");
	});

	it("labels a desktop browser", () => {
		expect(
			deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15"),
		).toBe("Safari on macOS");
	});

	it("labels the LucaScale desktop agent", () => {
		expect(deviceLabel("LucaScale-Desktop/1.0")).toBe("LucaScale Desktop on Windows");
	});

	it("treats recent working_at as working", () => {
		expect(isWorking(new Date().toISOString())).toBe(true);
		expect(isWorking(new Date(Date.now() - 4 * 60 * 1000).toISOString())).toBe(false);
		expect(isWorking(null)).toBe(false);
	});

	it("sets working_at only for desktop presence", async () => {
		const secret = "super-secret-value";
		const calls: { url: string; init?: RequestInit }[] = [];
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
			const url = String(input);
			calls.push({ url, init });
			if (url.endsWith("/auth/v1/user")) {
				return new Response(
					JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			}
			if (url.includes("/rest/v1/profiles") && (!init?.method || init.method === "GET")) {
				return new Response(JSON.stringify([{ desktop_app_access: true }]), {
					status: 200,
					headers: { "content-type": "application/json" },
				});
			}
			return new Response(null, { status: 201 });
		});

		const envWithSupabase = {
			...env,
			SUPABASE_URL: "https://example.supabase.co",
			SUPABASE_PUBLISHABLE_KEY: "publishable-key",
			SUPABASE_SECRET_KEY: secret,
		};

		await worker.fetch(
			new Request("http://example.com/api/presence", {
				method: "POST",
				headers: {
					authorization: `Bearer ${"c".repeat(40)}`,
					"user-agent": "Mozilla/5.0 Chrome/120",
					"content-type": "application/json",
				},
				body: JSON.stringify({}),
			}),
			envWithSupabase,
			createExecutionContext(),
		);

		const browserPatch = calls.find(
			(call) => call.url.includes("/rest/v1/profiles") && call.init?.method === "PATCH",
		);
		expect(String(browserPatch?.init?.body ?? "")).toContain("last_seen_at");
		expect(String(browserPatch?.init?.body ?? "")).not.toContain("working_at");

		calls.length = 0;
		await worker.fetch(
			new Request("http://example.com/api/presence", {
				method: "POST",
				headers: {
					authorization: `Bearer ${"d".repeat(40)}`,
					"user-agent": "LucaScale-Desktop/1.0",
					"content-type": "application/json",
				},
				body: JSON.stringify({ source: "desktop" }),
			}),
			envWithSupabase,
			createExecutionContext(),
		);

		const desktopPatch = calls.find(
			(call) => call.url.includes("/rest/v1/profiles") && call.init?.method === "PATCH",
		);
		expect(String(desktopPatch?.init?.body ?? "")).toContain("working_at");
		fetchSpy.mockRestore();
	});

	it("rejects desktop presence without desktop_app_access", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			if (url.endsWith("/auth/v1/user")) {
				return new Response(
					JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			}
			if (url.includes("/rest/v1/profiles")) {
				return new Response(JSON.stringify([{ desktop_app_access: false }]), {
					status: 200,
					headers: { "content-type": "application/json" },
				});
			}
			return new Response(null, { status: 201 });
		});

		const response = await worker.fetch(
			new Request("http://example.com/api/presence", {
				method: "POST",
				headers: {
					authorization: `Bearer ${"e".repeat(40)}`,
					"content-type": "application/json",
				},
				body: JSON.stringify({ source: "desktop" }),
			}),
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: "super-secret-value",
			},
			createExecutionContext(),
		);
		expect(response.status).toBe(403);
		fetchSpy.mockRestore();
	});

	it("returns desktop access for the signed-in user", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
			const url = String(input);
			if (url.endsWith("/auth/v1/user")) {
				return new Response(
					JSON.stringify({ id: "11111111-1111-4111-8111-111111111111" }),
					{ status: 200, headers: { "content-type": "application/json" } },
				);
			}
			return new Response(JSON.stringify([{ desktop_app_access: true }]), {
				status: 200,
				headers: { "content-type": "application/json" },
			});
		});

		const response = await worker.fetch(
			new Request("http://example.com/api/desktop-access", {
				headers: { authorization: `Bearer ${"f".repeat(40)}` },
			}),
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_PUBLISHABLE_KEY: "publishable-key",
				SUPABASE_SECRET_KEY: "super-secret-value",
			},
			createExecutionContext(),
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ allowed: true });
		fetchSpy.mockRestore();
	});

	it("returns the public team roster without secrets", async () => {
		const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
			return new Response(
				JSON.stringify([
					{
						nickname: "Luca Bottin",
						username: "ironluca",
						avatar_url: null,
						working_at: new Date().toISOString(),
						team_sort: 1,
					},
					{
						nickname: "Luca Träbing",
						username: "lucatraebing",
						avatar_url: null,
						working_at: null,
						team_sort: 2,
					},
				]),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		});

		const response = await worker.fetch(
			new Request("http://example.com/api/team"),
			{
				...env,
				SUPABASE_URL: "https://example.supabase.co",
				SUPABASE_SECRET_KEY: "super-secret-value",
			},
			createExecutionContext(),
		);
		const text = await response.text();
		expect(response.status).toBe(200);
		expect(text).toContain("Luca Bottin");
		expect(text).toContain("Luca Träbing");
		expect(text).toContain('"working":true');
		expect(text).toContain('"working":false');
		expect(text).not.toContain("super-secret-value");
		expect(text).not.toContain("@gmail.com");
		fetchSpy.mockRestore();
	});
});
