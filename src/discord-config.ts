export const DISCORD_APPLICATION_ID = "1585747740837806283";
export const DISCORD_GUILD_ID = "1585054231017164883";
export const DISCORD_JOBS_CHANNEL_ID = "1585746708015480973";

export const CONNECT_BUTTON_ID = "connect_account";
export const POST_CONNECT_COMMAND = "post-connect";
export const CONNECT_TOKEN_TTL_MS = 20 * 60 * 1000;
export const CONNECT_TOKEN_PATTERN = /^[0-9a-f]{64}$/;
export const DISCORD_SNOWFLAKE = /^[0-9]{17,20}$/;

export function discordConfigured(env: Env): boolean {
	return Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_BOT_TOKEN);
}

export function connectPageUrl(origin: string, token: string): string {
	return `${origin.replace(/\/$/, "")}/business/connect?token=${token}`;
}
