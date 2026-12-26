import type { ReactNode } from "react";
import { showsStaffBadge } from "./types";

export function AuthFrame({ children }: { children: ReactNode }) {
	return (
		<div className="gate">
			<header className="gate-bar">
				<a className="gate-brand" href="/">
					<img src="/logo.png" alt="" width="28" height="28" />
					<span>LucaScale</span>
				</a>
			</header>
			<div className="gate-center">{children}</div>
		</div>
	);
}

export function Loading({ label = "Loading" }: { label?: string }) {
	return (
		<div className="center-state" role="status">
			{label}
		</div>
	);
}

export function Badges({
	profile,
}: {
	profile: { is_verified: boolean; is_staff: boolean; is_ironluca: boolean };
}) {
	return (
		<span className="badges">
			{profile.is_verified ? (
				<span className="badge-wrap" data-tip="Verified" tabIndex={0} aria-label="Verified">
					<img className="badge" src="/verified-badge.png" alt="" draggable={false} />
				</span>
			) : null}
			{showsStaffBadge(profile) ? (
				<span className="badge-wrap" data-tip="Staff" tabIndex={0} aria-label="Staff">
					<img className="badge" src="/staff-badge.png" alt="" draggable={false} />
				</span>
			) : null}
		</span>
	);
}

export function Avatar({
	name,
	url,
	size = 36,
}: {
	name: string;
	url?: string | null;
	size?: number;
}) {
	const letter = (name.trim()[0] || "?").toUpperCase();
	if (url) {
		return <img className="avatar" src={url} alt="" width={size} height={size} />;
	}
	return (
		<span className="avatar avatar-fallback" style={{ width: size, height: size }} aria-hidden="true">
			{letter}
		</span>
	);
}

export function displayName(nickname: string | null | undefined, username: string | null | undefined) {
	if (nickname && nickname.trim()) return nickname.trim();
	if (username) return username;
	return "New account";
}

export function personPath(
	username: string | null | undefined,
	options?: { selfId?: string; personId?: string },
) {
	if (options?.selfId && options.personId && options.selfId === options.personId) {
		return "/profile";
	}
	if (!username) return null;
	return `/u/${username}`;
}

export function formatCountry(code: string | null | undefined): string {
	const value = (code ?? "").trim().toUpperCase();
	if (!value) return "Unknown";
	if (value === "T1") return "Tor";
	try {
		return new Intl.DisplayNames(undefined, { type: "region" }).of(value) || value;
	} catch {
		return value;
	}
}

export function formatCountries(codes: Array<string | null | undefined>): string {
	const labels: string[] = [];
	for (const code of codes) {
		const label = formatCountry(code);
		if (label === "Unknown") continue;
		if (!labels.includes(label)) labels.push(label);
	}
	return labels.length > 0 ? labels.join(", ") : "Unknown";
}

export function countriesForUser(
	sessions: { user_id: string; country: string | null; last_seen: string }[],
	userId: string,
): string {
	return formatCountries(
		sessions
			.filter((session) => session.user_id === userId)
			.sort((a, b) => b.last_seen.localeCompare(a.last_seen))
			.map((session) => session.country),
	);
}

export function formatWhen(iso: string | null | undefined): string {
	if (!iso) return "Never";
	const then = new Date(iso).getTime();
	if (Number.isNaN(then)) return "Never";
	const delta = Date.now() - then;
	if (delta < 60_000) return "Just now";
	if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
	if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
	return new Date(iso).toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		year: "numeric",
	});
}

export function formatMoney(value: number | string | null | undefined): string {
	if (value == null || value === "") return "—";
	const amount = typeof value === "number" ? value : Number(value);
	if (Number.isNaN(amount)) return "—";
	return new Intl.NumberFormat(undefined, {
		style: "currency",
		currency: "EUR",
		maximumFractionDigits: 0,
	}).format(amount);
}

export function sortPeople<T extends { is_ironluca: boolean; is_verified: boolean; nickname: string | null; username: string | null }>(
	people: T[],
): T[] {
	return [...people].sort((a, b) => {
		const rank = (person: T) => (person.is_ironluca ? 0 : person.is_verified ? 1 : 2);
		const byRank = rank(a) - rank(b);
		if (byRank !== 0) return byRank;
		return displayName(a.nickname, a.username).localeCompare(displayName(b.nickname, b.username));
	});
}
