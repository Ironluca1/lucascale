export function friendlyError(error: { message?: string } | null | undefined): string {
	const message = error?.message?.toLowerCase() ?? "";
	if (message.includes("invalid username")) {
		return "Use 3–20 letters, numbers, or underscores.";
	}
	if (message.includes("username taken") || message.includes("duplicate")) {
		return "That username isn't available.";
	}
	if (message.includes("username already set")) return "Your username is already set.";
	if (message.includes("invalid nickname")) return "Nickname needs 1–40 characters.";
	if (message.includes("slow down")) return "Too many messages. Wait a moment.";
	if (message.includes("invalid message")) return "Write a message under 2,000 characters.";
	if (message.includes("not found")) return "That account isn't available.";
	if (message.includes("banned")) return "This account is suspended.";
	if (message.includes("username required")) return "Finish your profile first.";
	if (message.includes("invalid avatar")) return "Upload a PNG, JPG, WEBP, or GIF.";
	if (message.includes("mime") || message.includes("file size") || message.includes("payload")) {
		return "Use a PNG, JPG, WEBP, or GIF under 2 MB.";
	}
	if (message.includes("not allowed") || message.includes("forbidden") || message.includes("42501")) {
		return "You can't do that.";
	}
	return "Something went wrong. Try again.";
}

export function asChannelId(data: unknown): string | null {
	return typeof data === "string" && data.length > 0 ? data : null;
}
