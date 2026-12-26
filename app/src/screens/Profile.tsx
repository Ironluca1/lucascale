import { useEffect, useState, type FormEvent } from "react";
import { friendlyError } from "../api";
import { useAuth } from "../auth";
import type { Extras } from "../types";
import { Avatar, displayName } from "../ui";

const empty: Extras = {
	user_id: "",
	instagram: null,
	tiktok: null,
	x_handle: null,
	website: "",
	yearly_revenue: null,
};

export function ProfilePage() {
	const { client, profile, session, refreshProfile } = useAuth();
	const [nickname, setNickname] = useState(profile?.nickname ?? "");
	const [extras, setExtras] = useState<Extras>(empty);
	const [revenue, setRevenue] = useState("");
	const [error, setError] = useState("");
	const [saved, setSaved] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (!client || !profile) return;
		setNickname(profile.nickname ?? "");
		void client
			.from("profile_extras")
			.select("user_id, website, yearly_revenue")
			.eq("user_id", profile.id)
			.maybeSingle()
			.then(({ data }) => {
				const row = (data as Extras | null) ?? { ...empty, user_id: profile.id };
				setExtras(row);
				setRevenue(row.yearly_revenue == null ? "" : String(row.yearly_revenue));
			});
	}, [client, profile?.id]);

	if (!profile || !client) return null;

	async function save(event: FormEvent) {
		event.preventDefault();
		const nick = nickname.trim();
		if (nick.length < 1 || nick.length > 40) {
			setError("Nickname needs 1–40 characters.");
			return;
		}
		const amount = revenue.trim() === "" ? null : Number(revenue);
		if (amount != null && (Number.isNaN(amount) || amount < 0)) {
			setError("Yearly revenue needs to be a number, or left blank.");
			return;
		}
		setBusy(true);
		setError("");
		setSaved("");
		const { error: nameError } = await client!
			.from("profiles")
			.update({ nickname: nick })
			.eq("id", profile!.id);
		if (nameError) {
			setBusy(false);
			setError(friendlyError(nameError));
			return;
		}
		const { error: extraError } = await client!
			.from("profile_extras")
			.update({
				website: blank(extras.website),
				yearly_revenue: amount,
			})
			.eq("user_id", profile!.id);
		setBusy(false);
		if (extraError) {
			setError(friendlyError(extraError));
			return;
		}
		await refreshProfile();
		setSaved("Saved.");
	}

	async function upload(file: File) {
		if (!file.type.startsWith("image/") || file.size > 2_097_152) {
			setError("Use a PNG, JPG, WEBP, or GIF under 2 MB.");
			return;
		}
		setBusy(true);
		setError("");
		const path = `${profile!.id}/avatar`;
		const { error: uploadError } = await client!.storage.from("avatars").upload(path, file, {
			upsert: true,
			contentType: file.type,
		});
		if (uploadError) {
			setBusy(false);
			setError(friendlyError(uploadError));
			return;
		}
		const { data } = client!.storage.from("avatars").getPublicUrl(path);
		const { error: urlError } = await client!
			.from("profiles")
			.update({ avatar_url: `${data.publicUrl}?v=${Date.now()}` })
			.eq("id", profile!.id);
		setBusy(false);
		if (urlError) {
			setError(friendlyError(urlError));
			return;
		}
		await refreshProfile();
		setSaved("Photo updated.");
	}

	return (
		<section className="panel narrow">
			<h1>Profile</h1>
			<p className="muted">Everything here except your name is optional.</p>
			<form className="stack" onSubmit={(event) => void save(event)}>
				<div className="photo-row">
					<Avatar
						name={displayName(profile.nickname, profile.username)}
						url={profile.avatar_url}
						size={72}
					/>
					<label className="file">
						Change photo
						<input
							type="file"
							accept="image/png,image/jpeg,image/webp,image/gif"
							onChange={(event) => {
								const file = event.target.files?.[0];
								if (file) void upload(file);
							}}
						/>
					</label>
				</div>
				<p className="locked-label">Username</p>
				<p className="locked-value">{profile.username ? `@${profile.username}` : "—"}</p>
				<p className="locked-label">Email</p>
				<p className="locked-value">{session?.user.email ?? "—"}</p>
				<label htmlFor="profile-nickname">Nickname</label>
				<input
					id="profile-nickname"
					value={nickname}
					maxLength={40}
					onChange={(event) => setNickname(event.target.value)}
					required
				/>
				<label htmlFor="website">Website</label>
				<input
					id="website"
					value={extras.website ?? ""}
					maxLength={200}
					onChange={(event) =>
						setExtras((current) => ({ ...current, website: event.target.value }))
					}
				/>
				<label htmlFor="revenue">Yearly revenue, EUR</label>
				<input
					id="revenue"
					inputMode="decimal"
					value={revenue}
					onChange={(event) => setRevenue(event.target.value)}
					placeholder="Optional"
				/>
				{error ? (
					<p className="form-error" role="alert">
						{error}
					</p>
				) : null}
				{saved ? (
					<p className="form-note" role="status">
						{saved}
					</p>
				) : null}
				<button className="send" type="submit" disabled={busy}>
					{busy ? "Saving…" : "Save profile"}
				</button>
			</form>
		</section>
	);
}

function blank(value: string | null): string | null {
	const next = value?.trim() ?? "";
	return next.length === 0 ? null : next;
}
