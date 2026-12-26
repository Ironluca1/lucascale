const JOBS_FROM = "jobs@lucascale.xyz";
const CAREERS_URL = "https://lucascale.xyz/careers";

export function jobsAutoReplyText(id: string): string {
	return [
		"Thank you for writing to LucaScale. We received your application.",
		"",
		"Your job ID is:",
		id,
		"",
		"Please keep this ID private. Do not share it publicly. Use it only if you contact us about this application.",
		"",
		`You can check the current status at ${CAREERS_URL} with this ID.`,
	].join("\n");
}

export function jobsAutoReplyHtml(id: string): string {
	const escapedId = id.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
	return [
		"<p>Thank you for writing to LucaScale. We received your application.</p>",
		"<p>Your job ID is:</p>",
		`<p><strong>${escapedId}</strong></p>`,
		"<p>Please keep this ID private. Do not share it publicly. Use it only if you contact us about this application.</p>",
		`<p>You can check the current status at <a href="${CAREERS_URL}">${CAREERS_URL}</a> with this ID.</p>`,
	].join("");
}

function envelopeAddress(from: string): string {
	const trimmed = from.trim().toLowerCase();
	const angle = trimmed.match(/<([^>]+)>/);
	return (angle?.[1] ?? trimmed).trim();
}

export function shouldSkipJobsAutoReply(input: {
	from: string;
	headers: Headers;
}): boolean {
	const address = envelopeAddress(input.from);
	if (!address.includes("@")) return true;
	if (address.endsWith("@lucascale.xyz")) return true;

	const local = address.split("@")[0] ?? "";
	if (
		local === "mailer-daemon" ||
		local === "postmaster" ||
		address.startsWith("mailer-daemon@")
	) {
		return true;
	}

	const autoSubmitted = (input.headers.get("auto-submitted") || "")
		.trim()
		.toLowerCase();
	if (autoSubmitted && autoSubmitted !== "no") return true;

	const precedence = (input.headers.get("precedence") || "").trim().toLowerCase();
	if (
		precedence === "bulk" ||
		precedence === "list" ||
		precedence === "junk" ||
		precedence === "auto_reply"
	) {
		return true;
	}

	if (
		input.headers.get("x-autoreply") ||
		input.headers.get("x-autorespond") ||
		input.headers.get("x-auto-response-suppress")
	) {
		return true;
	}

	return false;
}

export async function sendJobsAutoReply(
	env: Env,
	message: ForwardableEmailMessage,
	id: string,
): Promise<void> {
	if (!env.EMAIL) {
		console.error("EMAIL send binding is not configured");
		return;
	}
	if (shouldSkipJobsAutoReply({ from: message.from, headers: message.headers })) {
		return;
	}

	const to = envelopeAddress(message.from);
	if (!to.includes("@") || to.length > 320) return;

	try {
		await env.EMAIL.send({
			to,
			from: { email: JOBS_FROM, name: "LucaScale Jobs" },
			subject: "We received your application",
			text: jobsAutoReplyText(id),
			html: jobsAutoReplyHtml(id),
		});
	} catch (error) {
		const code =
			error instanceof Error && "code" in error
				? String((error as { code?: unknown }).code ?? "")
				: "";
		console.error("Jobs auto-reply failed", code, error);
	}
}
