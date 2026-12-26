const STORAGE_KEY = "lucascale.discord.connect";
const TOKEN = /^[0-9a-f]{64}$/;

export function safeDiscordConnectToken(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const token = raw.trim().toLowerCase();
	return TOKEN.test(token) ? token : null;
}

export function rememberDiscordConnectToken(search: string): string | null {
	const next = safeDiscordConnectToken(new URLSearchParams(search).get("token"));
	if (next) sessionStorage.setItem(STORAGE_KEY, next);
	return next ?? safeDiscordConnectToken(sessionStorage.getItem(STORAGE_KEY));
}

export function peekDiscordConnectToken(): string | null {
	return safeDiscordConnectToken(sessionStorage.getItem(STORAGE_KEY));
}

export function takeDiscordConnectToken(): string | null {
	const token = peekDiscordConnectToken();
	if (token) sessionStorage.removeItem(STORAGE_KEY);
	return token;
}

export function hasDiscordConnectToken(): boolean {
	return peekDiscordConnectToken() !== null;
}
