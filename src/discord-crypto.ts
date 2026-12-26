const encoder = new TextEncoder();

export function hexToBytes(hex: string): Uint8Array | null {
	if (hex.length === 0 || hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
		return null;
	}
	const bytes = new Uint8Array(hex.length / 2);
	for (let i = 0; i < bytes.length; i++) {
		bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	}
	return bytes;
}

export function bytesToHex(bytes: ArrayBuffer | Uint8Array): string {
	const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
	return Array.from(view, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
	return bytesToHex(digest);
}

export function randomConnectToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return bytesToHex(bytes);
}

export async function verifyDiscordSignature(
	publicKeyHex: string,
	signatureHex: string,
	timestamp: string,
	body: string,
): Promise<boolean> {
	const publicKey = hexToBytes(publicKeyHex);
	const signature = hexToBytes(signatureHex);
	if (!publicKey || publicKey.length !== 32 || !signature || signature.length !== 64) {
		return false;
	}
	try {
		const key = await crypto.subtle.importKey(
			"raw",
			publicKey,
			{ name: "Ed25519" },
			false,
			["verify"],
		);
		return await crypto.subtle.verify(
			{ name: "Ed25519" },
			key,
			signature,
			encoder.encode(timestamp + body),
		);
	} catch {
		return false;
	}
}
