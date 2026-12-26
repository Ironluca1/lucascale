import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

export const USERNAME = /^[a-z0-9_]{3,20}$/;

export type UsernameStatus = "idle" | "invalid" | "checking" | "available" | "taken" | "error";

export function useUsernameAvailability(
	client: SupabaseClient | null,
	raw: string,
	enabled: boolean,
): UsernameStatus {
	const [status, setStatus] = useState<UsernameStatus>("idle");

	useEffect(() => {
		if (!enabled) {
			setStatus("idle");
			return;
		}
		const cleaned = cleanUsername(raw);
		if (!cleaned) {
			setStatus("idle");
			return;
		}
		if (cleaned === "ironluca") {
			setStatus("taken");
			return;
		}
		if (!USERNAME.test(cleaned)) {
			setStatus("invalid");
			return;
		}
		if (!client) {
			setStatus("checking");
			return;
		}

		let cancelled = false;
		setStatus("checking");
		const timer = window.setTimeout(() => {
			void client.rpc("username_available", { p_username: cleaned }).then(({ data, error }) => {
				if (cancelled) return;
				if (error) {
					setStatus("error");
					return;
				}
				setStatus(data === true ? "available" : "taken");
			});
		}, 280);

		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	}, [client, enabled, raw]);

	return status;
}

const PENDING_KEY = "lucascale-signup";

export type PendingSignup = {
	username: string;
	nickname: string;
};

export function usernameStatusText(status: UsernameStatus): string {
	if (status === "checking") return "Checking…";
	if (status === "available") return "Available";
	if (status === "taken") return "That username isn't available.";
	if (status === "invalid") return "Use 3–20 letters, numbers, or underscores.";
	if (status === "error") return "Couldn't check that username.";
	return "";
}

export function cleanUsername(value: string): string {
	return value.trim().toLowerCase();
}

export function savePending(pending: PendingSignup): void {
	localStorage.setItem(PENDING_KEY, JSON.stringify(pending));
}

export function readPending(): PendingSignup | null {
	try {
		const raw = localStorage.getItem(PENDING_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Partial<PendingSignup>;
		const username = cleanUsername(parsed.username ?? "");
		const nickname = (parsed.nickname ?? "").trim();
		if (!USERNAME.test(username) || nickname.length < 1 || nickname.length > 40) return null;
		return { username, nickname };
	} catch {
		return null;
	}
}

export function clearPending(): void {
	localStorage.removeItem(PENDING_KEY);
}

export function pendingFromMetadata(meta: object | undefined): PendingSignup | null {
	if (!meta) return null;
	const record = meta as Record<string, unknown>;
	const username = typeof record.signup_username === "string" ? cleanUsername(record.signup_username) : "";
	const nickname = typeof record.signup_nickname === "string" ? record.signup_nickname.trim() : "";
	if (!USERNAME.test(username) || username === "ironluca") return null;
	if (nickname.length < 1 || nickname.length > 40) return null;
	return { username, nickname };
}
