import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { mkdir, readFile, writeFile, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createClient } from "@supabase/supabase-js";

const execFileAsync = promisify(execFile);
const SITE = process.env.LUCASCALE_URL || "https://lucascale.xyz";
const HEARTBEAT_MS = 60_000;
const UA = "LucaScale-Desktop/1.0";
const DATA_DIR = join(process.env.APPDATA || join(homedir(), ".config"), "lucascale");
const SESSION_PATH = join(DATA_DIR, "session.json");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

async function ensureAutostart() {
	if (process.platform !== "win32") return;
	try {
		await execFileAsync(
			"powershell.exe",
			["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(ROOT, "scripts", "install-startup.ps1")],
			{ windowsHide: true },
		);
		console.log("Autostart enabled (Windows Startup folder).");
	} catch (err) {
		console.log(`Autostart skipped: ${err.message}`);
	}
}

async function loadSession() {
	try {
		const raw = await readFile(SESSION_PATH, "utf8");
		const data = JSON.parse(raw);
		if (data?.access_token && data?.refresh_token) return data;
	} catch {
		/* first run */
	}
	return null;
}

async function saveSession(session) {
	await mkdir(DATA_DIR, { recursive: true });
	await writeFile(
		SESSION_PATH,
		JSON.stringify(
			{
				access_token: session.access_token,
				refresh_token: session.refresh_token,
				expires_at: session.expires_at ?? null,
				email: session.user?.email ?? null,
			},
			null,
			2,
		),
		{ mode: 0o600 },
	);
}

async function clearSession() {
	try {
		await unlink(SESSION_PATH);
	} catch {
		/* ignore */
	}
}

async function ask(rl, prompt) {
	const value = (await rl.question(prompt)).trim();
	if (!value) throw new Error("Cancelled.");
	return value;
}

async function fetchConfig() {
	const res = await fetch(`${SITE}/api/public-config`, {
		headers: { accept: "application/json", "user-agent": UA },
	});
	if (!res.ok) throw new Error(`Could not load config (${res.status}).`);
	const body = await res.json();
	if (!body.supabaseUrl || !body.supabasePublishableKey) {
		throw new Error("Public config is missing Supabase keys.");
	}
	return body;
}

function clientFrom(config) {
	return createClient(config.supabaseUrl, config.supabasePublishableKey, {
		auth: {
			persistSession: false,
			autoRefreshToken: false,
			detectSessionInUrl: false,
		},
		global: { headers: { "X-Client-Info": "lucascale-desktop" } },
	});
}

function verifyPayloadFromInput(raw, email) {
	const value = raw.trim().replace(/^['"]|['"]$/g, "");
	if (!value) throw new Error("Cancelled.");
	if (/^\d{6,8}$/.test(value)) {
		return { email, token: value, type: "email" };
	}
	if (/^https?:\/\//i.test(value)) {
		const url = new URL(value);
		let token = url.searchParams.get("token");
		let tokenHash = url.searchParams.get("token_hash");
		const type = url.searchParams.get("type") || "magiclink";
		// Magic-link emails put the hash in ?token=… — verifyOtp wants token_hash.
		if (!tokenHash && token && !/^\d{6,8}$/.test(token)) {
			tokenHash = token;
			token = null;
		}
		if (tokenHash) return { token_hash: tokenHash, type: "magiclink" };
		if (token) return email ? { email, token, type } : { token, type };
		throw new Error("Could not find a token in that link.");
	}
	throw new Error("Paste the full Sign-in link from the email (or a 6-digit code).");
}

async function login(rl, supabase) {
	console.log("\nLucaScale Desktop — sign in once with your team email.");
	console.log("Bottin: compagnoneluca20@gmail.com");
	console.log("Träbing: gleggmire.berkoli@gmail.com\n");
	const email = await ask(rl, "Email: ");
	console.log("If you already have a Sign-in link, paste it now.");
	console.log("Leave empty only to request a new email.");
	let pasted = (await rl.question("Sign-in link: ")).trim();
	if (!pasted) {
		const { error: sendError } = await supabase.auth.signInWithOtp({
			email,
			options: { shouldCreateUser: false },
		});
		if (sendError) {
			if (/429|rate/i.test(sendError.message)) {
				throw new Error(
					"Email rate limit hit. Wait ~10–15 min, or paste a Sign-in link (no new email).",
				);
			}
			throw new Error(sendError.message);
		}
		console.log("Email sent. Right-click Sign in → Copy link address → paste here.");
		console.log("Do not open the link in the browser.");
		pasted = await ask(rl, "Sign-in link: ");
	}
	const { data, error } = await supabase.auth.verifyOtp(verifyPayloadFromInput(pasted, email));
	if (error || !data.session) throw new Error(error?.message || "Login failed.");
	await saveSession(data.session);
	return data.session;
}

async function restoreSession(supabase, stored) {
	const { data, error } = await supabase.auth.setSession({
		access_token: stored.access_token,
		refresh_token: stored.refresh_token,
	});
	if (error || !data.session) {
		await clearSession();
		throw new Error(error?.message || "Saved session expired. Sign in again.");
	}
	await saveSession(data.session);
	return data.session;
}

async function heartbeat(session) {
	const res = await fetch(`${SITE}/api/presence`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${session.access_token}`,
			"content-type": "application/json",
			"user-agent": UA,
		},
		body: JSON.stringify({ source: "desktop" }),
	});
	if (res.status === 401) {
		const err = new Error("Session rejected.");
		err.code = "unauthorized";
		throw err;
	}
	if (!res.ok) {
		const body = await res.text().catch(() => "");
		throw new Error(`Presence failed (${res.status}): ${body.slice(0, 120)}`);
	}
}

async function main() {
	const config = await fetchConfig();
	const supabase = clientFrom(config);
	const rl = createInterface({ input, output });

	let session;
	try {
		const stored = await loadSession();
		if (stored) {
			session = await restoreSession(supabase, stored);
			console.log(`Signed in as ${session.user?.email || stored.email || "team member"}.`);
		} else {
			session = await login(rl, supabase);
			console.log(`Signed in as ${session.user?.email}.`);
		}
	} finally {
		rl.close();
	}

	await ensureAutostart();

	console.log(`Heartbeat every ${HEARTBEAT_MS / 1000}s → ${SITE}`);
	console.log("Leave this window open. Ctrl+C to stop.\n");

	const tick = async () => {
		try {
			const { data, error } = await supabase.auth.refreshSession();
			if (!error && data.session) {
				session = data.session;
				await saveSession(session);
			}
			await heartbeat(session);
			console.log(`[${new Date().toLocaleTimeString()}] Working`);
		} catch (err) {
			console.error(`[${new Date().toLocaleTimeString()}] ${err.message}`);
			if (err.code === "unauthorized") {
				await clearSession();
				console.error("Sign in again with: npm start");
				process.exit(1);
			}
		}
	};

	await tick();
	setInterval(tick, HEARTBEAT_MS);
}

main().catch((err) => {
	console.error(err.message || err);
	process.exit(1);
});
