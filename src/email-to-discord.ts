/**
 * Inbound Email Routing → Discord webhook + forward to verified inbox.
 * General mail: DISCORD_EMAIL_WEBHOOK_URL
 * jobs@: DISCORD_JOBS_WEBHOOK_URL
 * luca.treabing@ (also luca.traebing@ / luca.träbing@): DISCORD_TRAEBING_WEBHOOK_URL
 * luca.bottin@: DISCORD_BOTTIN_WEBHOOK_URL
 */

import PostalMime from "postal-mime";
import type { Address, Attachment, Email } from "postal-mime";
import { sendJobsAutoReply } from "./jobs-auto-reply";
import { jobsMailLink, storeJobsEmail } from "./jobs-email-store";

const DISCORD_FIELD_MAX = 1_000;
const DISCORD_BODY_MAX = 3_500;
const DISCORD_DESCRIPTION_MAX = 4_000;
const DISCORD_CONTENT_MAX = 1_900;
const DISCORD_FILES_PER_MESSAGE = 10;
const DISCORD_FILE_MAX_BYTES = 20 * 1024 * 1024;
const DISCORD_REQUEST_BUDGET_BYTES = 24 * 1024 * 1024;
const DEFAULT_FORWARD_TO = "compagnoneluca20@gmail.com";
const JOBS_ADDRESS = "jobs@lucascale.xyz";
const TRAEBING_ADDRESSES = new Set([
	"luca.treabing@lucascale.xyz",
	"luca.traebing@lucascale.xyz",
	"luca.träbing@lucascale.xyz",
]);
const BOTTIN_ADDRESS = "luca.bottin@lucascale.xyz";

type DiscordFile = {
	filename: string;
	mimeType: string;
	bytes: ArrayBuffer;
};

type PersonalMailbox = {
	webhook: string | undefined;
	missing: string;
	username: string;
};

export function recipientAddress(to: string): string {
	const trimmed = to.trim().toLowerCase();
	const angle = trimmed.match(/<([^>]+)>/);
	return (angle?.[1] ?? trimmed).trim().normalize("NFC");
}

export function isJobsRecipient(to: string): boolean {
	return recipientAddress(to) === JOBS_ADDRESS;
}

export function personalMailboxFor(
	to: string,
	env: Pick<Env, "DISCORD_TRAEBING_WEBHOOK_URL" | "DISCORD_BOTTIN_WEBHOOK_URL">,
): PersonalMailbox | null {
	const address = recipientAddress(to);
	if (TRAEBING_ADDRESSES.has(address)) {
		return {
			webhook: env.DISCORD_TRAEBING_WEBHOOK_URL,
			missing: "DISCORD_TRAEBING_WEBHOOK_URL",
			username: "Luca Träbing",
		};
	}
	if (address === BOTTIN_ADDRESS) {
		return {
			webhook: env.DISCORD_BOTTIN_WEBHOOK_URL,
			missing: "DISCORD_BOTTIN_WEBHOOK_URL",
			username: "Luca Bottin",
		};
	}
	return null;
}

function escapeDiscord(text: string): string {
	return text.replace(/([\\*_`~|])/g, "\\$1");
}

function truncate(text: string, max: number): string {
	const t = text.trim();
	if (t.length <= max) return t;
	return `${t.slice(0, max - 1)}…`;
}

function plainFromHtml(html: string): string {
	return html
		.replace(/<style[\s\S]*?<\/style>/gi, " ")
		.replace(/<script[\s\S]*?<\/script>/gi, " ")
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/p>/gi, "\n\n")
		.replace(/<[^>]+>/g, " ")
		.replace(/&nbsp;/gi, " ")
		.replace(/&amp;/gi, "&")
		.replace(/&lt;/gi, "<")
		.replace(/&gt;/gi, ">")
		.replace(/&#39;/gi, "'")
		.replace(/&quot;/gi, '"')
		.replace(/[ \t]+\n/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.replace(/[ \t]{2,}/g, " ")
		.trim();
}

function formatAddress(address: Address): string {
	if (address.group) {
		const members = address.group.map((member) => formatAddress(member)).join(", ");
		return address.name ? `${address.name}: ${members}` : members;
	}
	const mailbox = address.address?.trim() || "";
	const name = address.name?.trim() || "";
	if (name && mailbox) return `${name} <${mailbox}>`;
	return name || mailbox;
}

function formatAddressList(addresses: Address[] | undefined): string {
	if (!addresses?.length) return "";
	return addresses.map(formatAddress).filter(Boolean).join(", ");
}

function attachmentBytes(content: Attachment["content"]): ArrayBuffer {
	if (typeof content === "string") {
		return new TextEncoder().encode(content).buffer;
	}
	if (content instanceof Uint8Array) {
		const copy = new Uint8Array(content.byteLength);
		copy.set(content);
		return copy.buffer;
	}
	return content;
}

function safeFilename(name: string | null, index: number, used: Set<string>): string {
	const trimmed = name?.trim() || `attachment-${index + 1}`;
	const cleaned = trimmed.replace(/[/\\?%*:|"<>]/g, "_").slice(0, 180) || `attachment-${index + 1}`;
	if (!used.has(cleaned.toLowerCase())) {
		used.add(cleaned.toLowerCase());
		return cleaned;
	}
	const dot = cleaned.lastIndexOf(".");
	const stem = dot > 0 ? cleaned.slice(0, dot) : cleaned;
	const ext = dot > 0 ? cleaned.slice(dot) : "";
	let n = 2;
	let candidate = `${stem}-${n}${ext}`;
	while (used.has(candidate.toLowerCase())) {
		n += 1;
		candidate = `${stem}-${n}${ext}`;
	}
	used.add(candidate.toLowerCase());
	return candidate;
}

function webhookExecuteUrl(webhook: string): string {
	const url = new URL(webhook);
	url.searchParams.set("wait", "true");
	return url.toString();
}

async function postDiscordPayload(
	webhook: string,
	payload: Record<string, unknown>,
	files: DiscordFile[] = [],
): Promise<void> {
	const body =
		files.length === 0
			? JSON.stringify(payload)
			: (() => {
					const form = new FormData();
					form.set("payload_json", JSON.stringify(payload));
					for (const [index, file] of files.entries()) {
						form.set(
							`files[${index}]`,
							new File([file.bytes], file.filename, {
								type: file.mimeType || "application/octet-stream",
							}),
						);
					}
					return form;
				})();

	const discordRes = await fetch(webhookExecuteUrl(webhook), {
		method: "POST",
		headers: files.length === 0 ? { "content-type": "application/json" } : undefined,
		body,
	});

	if (!discordRes.ok) {
		const detail = await discordRes.text().catch(() => "");
		console.error("Discord webhook failed", discordRes.status, detail.slice(0, 200));
		throw new Error(`Discord webhook failed: ${discordRes.status}`);
	}
}

async function postDiscordEmbed(
	webhook: string,
	embed: Record<string, unknown>,
	username: string,
): Promise<void> {
	await postDiscordPayload(webhook, {
		username,
		embeds: [embed],
		allowed_mentions: { parse: [] },
	});
}

function chunkText(text: string, max: number): string[] {
	const chunks: string[] = [];
	let rest = text;
	while (rest.length > 0) {
		chunks.push(rest.slice(0, max));
		rest = rest.slice(max);
	}
	return chunks;
}

function collectDiscordFiles(parsed: Email, raw: ArrayBuffer): {
	files: DiscordFile[];
	skipped: string[];
} {
	const used = new Set<string>();
	const files: DiscordFile[] = [];
	const skipped: string[] = [];

	for (const [index, attachment] of (parsed.attachments ?? []).entries()) {
		const filename = safeFilename(attachment.filename, index, used);
		const bytes = attachmentBytes(attachment.content);
		if (bytes.byteLength > DISCORD_FILE_MAX_BYTES) {
			skipped.push(`${filename} (${bytes.byteLength} bytes)`);
			continue;
		}
		files.push({
			filename,
			mimeType: attachment.mimeType?.trim() || "application/octet-stream",
			bytes,
		});
	}

	if (raw.byteLength <= DISCORD_FILE_MAX_BYTES) {
		files.push({
			filename: safeFilename("message.eml", files.length, used),
			mimeType: "application/octet-stream",
			bytes: raw,
		});
	} else {
		skipped.push(`message.eml (${raw.byteLength} bytes)`);
	}

	return { files, skipped };
}

function batchDiscordFiles(files: DiscordFile[]): DiscordFile[][] {
	const batches: DiscordFile[][] = [];
	let current: DiscordFile[] = [];
	let currentSize = 0;

	for (const file of files) {
		const wouldOverflow =
			current.length >= DISCORD_FILES_PER_MESSAGE ||
			(current.length > 0 && currentSize + file.bytes.byteLength > DISCORD_REQUEST_BUDGET_BYTES);
		if (wouldOverflow) {
			batches.push(current);
			current = [];
			currentSize = 0;
		}
		current.push(file);
		currentSize += file.bytes.byteLength;
	}
	if (current.length > 0) batches.push(current);
	return batches;
}

function personalAttachmentNote(
	files: DiscordFile[],
	skipped: string[],
	forwardTo: string,
): string {
	const posted = files.filter((file) => file.filename !== "message.eml");
	const lines = [
		posted.length > 0
			? `${posted.length} file(s) attached below`
			: "No separate attachments",
		files.some((file) => file.filename === "message.eml")
			? "Original message attached as message.eml"
			: "Original message too large for Discord",
		`Full mail also forwarded to ${forwardTo}`,
	];
	if (skipped.length > 0) {
		lines.push(`Not uploaded: ${skipped.join(", ")}`);
	}
	return lines.join("\n");
}

async function postPersonalMail(
	webhook: string,
	username: string,
	input: {
		parsed: Email;
		raw: ArrayBuffer;
		to: string;
		fromEnvelope: string;
		fromHeader: string;
		subject: string;
		bodyText: string;
		forwardTo: string;
	},
): Promise<void> {
	const { files, skipped } = collectDiscordFiles(input.parsed, input.raw);
	const batches = batchDiscordFiles(files);
	const firstBatch = batches[0] ?? [];
	const previewImage = firstBatch.find((file) => file.mimeType.startsWith("image/"));

	const fields: { name: string; value: string; inline: boolean }[] = [
		{
			name: "To",
			value: escapeDiscord(truncate(input.to, DISCORD_FIELD_MAX)),
			inline: true,
		},
		{
			name: "From (envelope)",
			value: escapeDiscord(truncate(input.fromEnvelope, DISCORD_FIELD_MAX)),
			inline: true,
		},
		{
			name: "From (header)",
			value: escapeDiscord(truncate(input.fromHeader || input.fromEnvelope, DISCORD_FIELD_MAX)),
			inline: false,
		},
	];

	const cc = formatAddressList(input.parsed.cc);
	if (cc) {
		fields.push({
			name: "Cc",
			value: escapeDiscord(truncate(cc, DISCORD_FIELD_MAX)),
			inline: false,
		});
	}
	const bcc = formatAddressList(input.parsed.bcc);
	if (bcc) {
		fields.push({
			name: "Bcc",
			value: escapeDiscord(truncate(bcc, DISCORD_FIELD_MAX)),
			inline: false,
		});
	}
	const replyTo = formatAddressList(input.parsed.replyTo);
	if (replyTo) {
		fields.push({
			name: "Reply-To",
			value: escapeDiscord(truncate(replyTo, DISCORD_FIELD_MAX)),
			inline: false,
		});
	}
	if (input.parsed.date) {
		fields.push({
			name: "Date",
			value: escapeDiscord(truncate(input.parsed.date, DISCORD_FIELD_MAX)),
			inline: true,
		});
	}
	if (input.parsed.messageId) {
		fields.push({
			name: "Message-ID",
			value: escapeDiscord(truncate(input.parsed.messageId, DISCORD_FIELD_MAX)),
			inline: false,
		});
	}

	fields.push({
		name: "Attachments",
		value: escapeDiscord(
			truncate(personalAttachmentNote(files, skipped, input.forwardTo), DISCORD_FIELD_MAX),
		),
		inline: false,
	});

	const description = escapeDiscord(truncate(input.bodyText, DISCORD_DESCRIPTION_MAX));
	const embed: Record<string, unknown> = {
		title: truncate(escapeDiscord(input.subject), 250),
		description: description || "(empty body)",
		color: 0xeb459e,
		fields,
		timestamp: new Date().toISOString(),
		footer: {
			text: "LucaScale personal email · lucascale.xyz",
		},
	};
	if (previewImage) {
		embed.image = { url: `attachment://${previewImage.filename}` };
	}

	await postDiscordPayload(
		webhook,
		{
			username,
			embeds: [embed],
			allowed_mentions: { parse: [] },
		},
		firstBatch,
	);

	for (const [index, batch] of batches.slice(1).entries()) {
		await postDiscordPayload(
			webhook,
			{
				username,
				content: `More attachments (${index + 2}/${batches.length})`,
				allowed_mentions: { parse: [] },
			},
			batch,
		);
	}

	const remainder = input.bodyText.trim().slice(DISCORD_DESCRIPTION_MAX);
	if (remainder) {
		for (const chunk of chunkText(remainder, DISCORD_CONTENT_MAX)) {
			await postDiscordPayload(webhook, {
				username,
				content: chunk,
				allowed_mentions: { parse: [] },
			});
		}
	}

	if (input.parsed.html && !input.parsed.text?.trim()) {
		const htmlFile: DiscordFile = {
			filename: "message.html",
			mimeType: "text/html; charset=utf-8",
			bytes: new TextEncoder().encode(input.parsed.html).buffer,
		};
		if (htmlFile.bytes.byteLength <= DISCORD_FILE_MAX_BYTES) {
			await postDiscordPayload(
				webhook,
				{
					username,
					content: "HTML version of this message",
					allowed_mentions: { parse: [] },
				},
				[htmlFile],
			);
		}
	}
}

export async function handleInboundEmail(
	message: ForwardableEmailMessage,
	env: Env,
): Promise<void> {
	const jobsMail = isJobsRecipient(message.to);
	const personal = jobsMail ? null : personalMailboxFor(message.to, env);

	const webhook = jobsMail
		? env.DISCORD_JOBS_WEBHOOK_URL
		: personal
			? personal.webhook
			: env.DISCORD_EMAIL_WEBHOOK_URL;
	if (!webhook) {
		const missing = jobsMail
			? "DISCORD_JOBS_WEBHOOK_URL"
			: personal
				? personal.missing
				: "DISCORD_EMAIL_WEBHOOK_URL";
		console.error(`${missing} is not configured`);
		throw new Error(`${missing} missing`);
	}

	const forwardTo = (env.EMAIL_FORWARD_TO || DEFAULT_FORWARD_TO).trim();
	if (!forwardTo) {
		throw new Error("EMAIL_FORWARD_TO missing");
	}

	// Buffer once — message.raw is single-use; forward() still uses the original message.
	const raw = await new Response(message.raw).arrayBuffer();
	const parsed = await PostalMime.parse(raw);

	const subject = parsed.subject?.trim() || "(no subject)";
	const fromHeader = parsed.from
		? [parsed.from.name, parsed.from.address].filter(Boolean).join(" ").trim()
		: message.from;
	const bodyText =
		parsed.text?.trim() ||
		(parsed.html ? plainFromHtml(parsed.html) : "") ||
		"(empty body)";
	const attachmentCount = parsed.attachments?.length ?? 0;
	const attachmentNote =
		attachmentCount > 0
			? `${attachmentCount} attachment(s) — full mail + files forwarded to ${forwardTo}`
			: `— (full mail also forwarded to ${forwardTo})`;

	let viewerUrl: string | null = null;
	if (jobsMail) {
		const storedId = await storeJobsEmail(env, {
			parsed,
			to: message.to,
			fromEnvelope: message.from,
			fromHeader: fromHeader || message.from,
			subject,
			text: bodyText,
		});
		if (storedId) {
			viewerUrl = jobsMailLink(env, storedId);
			await sendJobsAutoReply(env, message, storedId);
		}
	}

	if (personal) {
		await postPersonalMail(webhook, personal.username, {
			parsed,
			raw,
			to: message.to,
			fromEnvelope: message.from,
			fromHeader: fromHeader || message.from,
			subject,
			bodyText,
			forwardTo,
		});
		await message.forward(forwardTo);
		return;
	}

	const embed: Record<string, unknown> = {
		title: truncate(escapeDiscord(subject), 250),
		color: jobsMail ? 0x57f287 : 0x5865f2,
		fields: [
			{
				name: "To",
				value: escapeDiscord(truncate(message.to, DISCORD_FIELD_MAX)),
				inline: true,
			},
			{
				name: "From (envelope)",
				value: escapeDiscord(truncate(message.from, DISCORD_FIELD_MAX)),
				inline: true,
			},
			{
				name: "From (header)",
				value: escapeDiscord(truncate(fromHeader || message.from, DISCORD_FIELD_MAX)),
				inline: false,
			},
			{
				name: "Body",
				value: escapeDiscord(truncate(bodyText, DISCORD_BODY_MAX)),
				inline: false,
			},
			{
				name: "Attachments",
				value: escapeDiscord(truncate(attachmentNote, DISCORD_FIELD_MAX)),
				inline: false,
			},
		],
		timestamp: new Date().toISOString(),
		footer: {
			text: jobsMail
				? "LucaScale jobs email · lucascale.xyz"
				: "LucaScale inbound email · lucascale.xyz",
		},
	};

	if (viewerUrl) {
		embed.url = viewerUrl;
		(embed.fields as { name: string; value: string; inline: boolean }[]).push({
			name: "Open",
			value: `[View full email](${viewerUrl})`,
			inline: false,
		});
	}

	await postDiscordEmbed(
		webhook,
		embed,
		jobsMail ? "LucaScale Jobs" : "LucaScale Mail",
	);
	await message.forward(forwardTo);
}
