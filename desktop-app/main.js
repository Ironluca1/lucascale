const {
	app,
	BrowserWindow,
	BrowserView,
	Tray,
	Menu,
	nativeImage,
	ipcMain,
	shell,
	dialog,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const SITE = process.env.LUCASCALE_URL || "https://lucascale.xyz";
const BUSINESS_URL = `${SITE.replace(/\/$/, "")}/business/`;
const UA = "LucaScale-Desktop/1.0";
const HEARTBEAT_MS = 60_000;
const SESSION_POLL_MS = 5_000;
const PROTOCOL = "lucascale";
const TITLEBAR_HEIGHT = 44;
const PARTITION = "persist:lucascale";

Menu.setApplicationMenu(null);

if (process.defaultApp) {
	if (process.argv.length >= 2) {
		app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [
			path.resolve(process.argv[1]),
		]);
	}
} else {
	app.setAsDefaultProtocolClient(PROTOCOL);
}

const dataDir = path.join(app.getPath("appData"), "lucascale");
const sessionPath = path.join(dataDir, "electron-session.json");
const legacySessionPath = path.join(dataDir, "session.json");

/** @type {BrowserWindow | null} */
let mainWindow = null;
/** @type {BrowserView | null} */
let contentView = null;
/** @type {Tray | null} */
let tray = null;
let quitting = false;
let heartbeatTimer = null;
let sessionPollTimer = null;
let workingOk = false;
let lastError = "";

const startHidden =
	process.argv.includes("--hidden") ||
	process.argv.includes("--openAsHidden") ||
	app.getLoginItemSettings().wasOpenedAsHidden === true;

function appIconPath() {
	const ico = path.join(__dirname, "icon.ico");
	const png = path.join(__dirname, "icon.png");
	if (fs.existsSync(ico)) return ico;
	return png;
}

function loadAppImage() {
	const image = nativeImage.createFromPath(appIconPath());
	return image.isEmpty() ? nativeImage.createEmpty() : image;
}

function ensureDataDir() {
	fs.mkdirSync(dataDir, { recursive: true });
}

function readSession() {
	for (const file of [sessionPath, legacySessionPath]) {
		try {
			const raw = JSON.parse(fs.readFileSync(file, "utf8"));
			if (raw?.access_token && raw?.refresh_token) return raw;
		} catch {
			/* missing / invalid */
		}
	}
	return null;
}

function saveSession(session) {
	ensureDataDir();
	fs.writeFileSync(
		sessionPath,
		JSON.stringify(
			{
				access_token: session.access_token,
				refresh_token: session.refresh_token,
				expires_at: session.expires_at ?? null,
				email: session.email ?? null,
			},
			null,
			2,
		),
		{ mode: 0o600 },
	);
}

function clearSession() {
	for (const file of [sessionPath, legacySessionPath]) {
		try {
			fs.unlinkSync(file);
		} catch {
			/* ignore */
		}
	}
}

function parseStoredAuth(raw) {
	if (!raw) return null;
	try {
		const data = typeof raw === "string" ? JSON.parse(raw) : raw;
		const access = data.access_token || data.accessToken;
		const refresh = data.refresh_token || data.refreshToken;
		if (!access || !refresh) return null;
		return {
			access_token: access,
			refresh_token: refresh,
			expires_at: data.expires_at ?? data.expiresAt ?? null,
			email: data.user?.email ?? data.email ?? null,
		};
	} catch {
		return null;
	}
}

function contentWebContents() {
	if (!contentView || contentView.webContents.isDestroyed()) return null;
	return contentView.webContents;
}

async function pullSessionFromWindow() {
	const wc = contentWebContents();
	if (!wc) return null;
	try {
		const raw = await wc.executeJavaScript(
			`(() => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith("sb-") && key.includes("auth")) {
            const value = localStorage.getItem(key);
            if (value && value.includes("access_token")) return value;
          }
        }
        return null;
      })()`,
			true,
		);
		const session = parseStoredAuth(raw);
		if (session) saveSession(session);
		return session;
	} catch {
		return null;
	}
}

async function refreshSession(session) {
	const configRes = await fetch(`${SITE}/api/public-config`, {
		headers: { accept: "application/json", "user-agent": UA },
	});
	if (!configRes.ok) throw new Error(`config ${configRes.status}`);
	const config = await configRes.json();
	const res = await fetch(
		`${config.supabaseUrl}/auth/v1/token?grant_type=refresh_token`,
		{
			method: "POST",
			headers: {
				apikey: config.supabasePublishableKey,
				authorization: `Bearer ${config.supabasePublishableKey}`,
				"content-type": "application/json",
				"user-agent": UA,
			},
			body: JSON.stringify({ refresh_token: session.refresh_token }),
		},
	);
	if (!res.ok) {
		const err = new Error(`refresh ${res.status}`);
		err.status = res.status;
		throw err;
	}
	const body = await res.json();
	const next = {
		access_token: body.access_token,
		refresh_token: body.refresh_token,
		expires_at: body.expires_at ?? null,
		email: session.email ?? body.user?.email ?? null,
	};
	saveSession(next);
	return next;
}

async function checkAccess(session) {
	const res = await fetch(`${SITE}/api/desktop-access`, {
		headers: {
			authorization: `Bearer ${session.access_token}`,
			"user-agent": UA,
		},
	});
	if (res.status === 401) {
		const err = new Error("unauthorized");
		err.status = 401;
		throw err;
	}
	if (!res.ok) throw new Error(`access ${res.status}`);
	const body = await res.json();
	return Boolean(body.allowed);
}

async function sendHeartbeat(session) {
	const res = await fetch(`${SITE}/api/presence`, {
		method: "POST",
		headers: {
			authorization: `Bearer ${session.access_token}`,
			"content-type": "application/json",
			"user-agent": UA,
		},
		body: JSON.stringify({ source: "desktop" }),
	});
	if (res.status === 401 || res.status === 403) {
		const err = new Error(res.status === 403 ? "no-access" : "unauthorized");
		err.status = res.status;
		throw err;
	}
	if (!res.ok) throw new Error(`presence ${res.status}`);
}

function updateTrayMenu() {
	if (!tray) return;
	const status = !readSession()
		? "Not signed in"
		: workingOk
			? "Working"
			: lastError || "Away / error";
	const menu = Menu.buildFromTemplate([
		{ label: `LucaScale — ${status}`, enabled: false },
		{ type: "separator" },
		{ label: "Open", click: () => showMainWindow() },
		{ label: "Enter login code…", click: () => void promptLoginCode() },
		{ label: "Open website", click: () => shell.openExternal(SITE) },
		{ type: "separator" },
		{
			label: "Sign out (stop Working)",
			click: () => {
				clearSession();
				workingOk = false;
				lastError = "Signed out";
				updateTrayMenu();
				const wc = contentWebContents();
				if (wc) void wc.loadURL(BUSINESS_URL);
			},
		},
		{
			label: "Quit",
			click: () => {
				quitting = true;
				app.quit();
			},
		},
	]);
	tray.setContextMenu(menu);
	tray.setToolTip(`LucaScale — ${status}`);
}

async function heartbeatTick() {
	let session = readSession();
	if (!session) session = await pullSessionFromWindow();
	if (!session) {
		workingOk = false;
		lastError = "Sign in via Open";
		updateTrayMenu();
		return;
	}

	try {
		const expiresAt = Number(session.expires_at) || 0;
		const now = Math.floor(Date.now() / 1000);
		if (!expiresAt || now >= expiresAt - 120) {
			session = await refreshSession(session);
		}
		const allowed = await checkAccess(session);
		if (!allowed) {
			workingOk = false;
			lastError = "No desktop access";
			updateTrayMenu();
			return;
		}
		await sendHeartbeat(session);
		workingOk = true;
		lastError = "";
	} catch (err) {
		workingOk = false;
		lastError = err.message || "Heartbeat failed";
		if (err.status === 401) clearSession();
	}
	updateTrayMenu();
}

function startHeartbeat() {
	if (heartbeatTimer) clearInterval(heartbeatTimer);
	void heartbeatTick();
	heartbeatTimer = setInterval(() => void heartbeatTick(), HEARTBEAT_MS);
}

function createTray() {
	let image = loadAppImage();
	if (!image.isEmpty()) {
		image = image.resize({ width: 32, height: 32, quality: "best" });
	}
	tray = new Tray(image);
	tray.on("double-click", () => showMainWindow());
	updateTrayMenu();
}

function layoutContentView() {
	if (!mainWindow || mainWindow.isDestroyed() || !contentView) return;
	const [width, height] = mainWindow.getContentSize();
	contentView.setBounds({
		x: 0,
		y: TITLEBAR_HEIGHT,
		width,
		height: Math.max(0, height - TITLEBAR_HEIGHT),
	});
}

function loadContent(url) {
	const wc = contentWebContents();
	if (wc) void wc.loadURL(url);
}

function createWindow() {
	mainWindow = new BrowserWindow({
		width: 1280,
		height: 860,
		minWidth: 900,
		minHeight: 600,
		show: false,
		frame: false,
		title: "LucaScale",
		icon: appIconPath(),
		backgroundColor: "#f8f7f3",
		webPreferences: {
			preload: path.join(__dirname, "shell-preload.js"),
			contextIsolation: true,
			nodeIntegration: false,
		},
	});
	if (process.platform === "win32") {
		mainWindow.setIcon(loadAppImage());
	}

	mainWindow.on("close", (event) => {
		if (!quitting) {
			event.preventDefault();
			mainWindow.hide();
		}
	});
	mainWindow.on("resize", () => layoutContentView());
	mainWindow.on("maximize", () => layoutContentView());
	mainWindow.on("unmaximize", () => layoutContentView());

	contentView = new BrowserView({
		webPreferences: {
			preload: path.join(__dirname, "preload.js"),
			contextIsolation: true,
			nodeIntegration: false,
			partition: PARTITION,
		},
	});
	mainWindow.setBrowserView(contentView);
	layoutContentView();

	const wc = contentView.webContents;
	wc.setWindowOpenHandler(({ url }) => {
		shell.openExternal(url);
		return { action: "deny" };
	});
	wc.on("did-finish-load", () => {
		void pullSessionFromWindow().then(() => heartbeatTick());
	});
	wc.on("page-title-updated", (event) => {
		event.preventDefault();
		if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle("LucaScale");
	});
	wc.setUserAgent(`${wc.getUserAgent()} ${UA}`);

	void mainWindow.loadFile(path.join(__dirname, "shell.html"));
	void wc.loadURL(BUSINESS_URL);
}

function showMainWindow() {
	if (!mainWindow || mainWindow.isDestroyed()) createWindow();
	mainWindow.show();
	mainWindow.focus();
	void pullSessionFromWindow();
}

function parseAuthDeepLink(rawUrl) {
	try {
		const normalized = rawUrl.replace(`${PROTOCOL}://`, "https://placeholder/");
		const url = new URL(normalized);
		const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
		const query = url.searchParams;
		const code = (query.get("code") || hash.get("code") || "").trim().toUpperCase();
		if (/^[A-Z0-9]{6}$/.test(code)) return { code };
		const access =
			hash.get("access_token") ||
			query.get("access_token") ||
			hash.get("accessToken");
		const refresh =
			hash.get("refresh_token") ||
			query.get("refresh_token") ||
			hash.get("refreshToken");
		if (!access || !refresh) return null;
		const expires =
			hash.get("expires_at") || query.get("expires_at") || hash.get("expiresAt");
		return {
			access_token: access,
			refresh_token: refresh,
			expires_at: expires ? Number(expires) : null,
			email: null,
		};
	} catch {
		return null;
	}
}

function authHashFromSession(session) {
	const params = new URLSearchParams({
		access_token: session.access_token,
		refresh_token: session.refresh_token,
		token_type: "bearer",
	});
	if (session.expires_at) params.set("expires_at", String(session.expires_at));
	return `#${params.toString()}`;
}

async function redeemHandoffCode(code) {
	const res = await fetch(
		`${SITE}/api/desktop-handoff?code=${encodeURIComponent(code)}`,
		{ headers: { accept: "application/json", "user-agent": UA } },
	);
	if (!res.ok) {
		const err = new Error(`handoff ${res.status}`);
		err.status = res.status;
		throw err;
	}
	const body = await res.json();
	if (!body.access_token || !body.refresh_token) throw new Error("handoff incomplete");
	return {
		access_token: body.access_token,
		refresh_token: body.refresh_token,
		expires_at: body.expires_at ?? null,
		email: null,
	};
}

async function applySession(session) {
	saveSession(session);
	showMainWindow();
	loadContent(`${BUSINESS_URL}${authHashFromSession(session)}`);
	void heartbeatTick();
}

async function handleAuthDeepLink(rawUrl) {
	const parsed = parseAuthDeepLink(rawUrl);
	if (!parsed) {
		showMainWindow();
		return;
	}
	try {
		if (parsed.code) {
			const session = await redeemHandoffCode(parsed.code);
			await applySession(session);
			return;
		}
		await applySession(parsed);
	} catch (err) {
		showMainWindow();
		dialog.showErrorBox(
			"LucaScale login",
			`Sign-in failed (${err.message}). Use tray → Enter login code with the code from the browser page.`,
		);
	}
}

async function promptLoginCode() {
	showMainWindow();
	if (!mainWindow || mainWindow.isDestroyed()) return;
	const code = await mainWindow.webContents.executeJavaScript(
		`window.prompt("Enter the 6-character login code from the browser page:")`,
		true,
	);
	if (!code || typeof code !== "string") return;
	const cleaned = code.trim().toUpperCase();
	if (!/^[A-Z0-9]{6}$/.test(cleaned)) {
		dialog.showErrorBox("LucaScale login", "That code looks invalid.");
		return;
	}
	try {
		const session = await redeemHandoffCode(cleaned);
		await applySession(session);
	} catch (err) {
		dialog.showErrorBox(
			"LucaScale login",
			`Could not use that code (${err.message}). Request a new sign-in email.`,
		);
	}
}

function findDeepLink(argv = process.argv) {
	return argv.find((arg) => typeof arg === "string" && arg.startsWith(`${PROTOCOL}://`));
}

function enableAutostartHidden() {
	app.setLoginItemSettings({
		openAtLogin: true,
		openAsHidden: true,
		path: process.execPath,
		args: app.isPackaged ? ["--hidden"] : [path.resolve(__filename), "--hidden"],
	});
}

ipcMain.on("session-from-page", (_event, payload) => {
	const session = parseStoredAuth(payload);
	if (session) {
		saveSession(session);
		void heartbeatTick();
	}
});

ipcMain.on("shell-window", (_event, action) => {
	if (!mainWindow || mainWindow.isDestroyed()) return;
	if (action === "minimize") mainWindow.minimize();
	if (action === "maximize") {
		if (mainWindow.isMaximized()) mainWindow.unmaximize();
		else mainWindow.maximize();
	}
	if (action === "close") mainWindow.close();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
	app.quit();
} else {
	app.on("second-instance", (_event, argv) => {
		const link = findDeepLink(argv);
		if (link) void handleAuthDeepLink(link);
		else showMainWindow();
	});

	app.whenReady().then(() => {
		if (process.platform === "win32") {
			app.setAppUserModelId("xyz.lucascale.desktop");
		}
		ensureDataDir();
		enableAutostartHidden();
		createTray();
		const bootLink = findDeepLink();
		if (bootLink) void handleAuthDeepLink(bootLink);
		else if (!startHidden) showMainWindow();
		startHeartbeat();
		sessionPollTimer = setInterval(() => void pullSessionFromWindow(), SESSION_POLL_MS);

		app.on("activate", () => showMainWindow());
	});

	app.on("open-url", (event, url) => {
		event.preventDefault();
		void handleAuthDeepLink(url);
	});

	app.on("before-quit", () => {
		quitting = true;
		if (heartbeatTimer) clearInterval(heartbeatTimer);
		if (sessionPollTimer) clearInterval(sessionPollTimer);
	});

	app.on("window-all-closed", () => {
		/* stay alive for tray + heartbeat */
	});
}
