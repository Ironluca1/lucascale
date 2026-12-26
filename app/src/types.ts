export const GENERAL_CHANNEL_ID = "00000000-0000-4000-8000-000000000001";

export type PublicConfig = {
	supabaseUrl: string;
	supabasePublishableKey: string;
	turnstileSiteKey: string;
};

export type Profile = {
	id: string;
	username: string | null;
	nickname: string | null;
	avatar_url: string | null;
	is_staff: boolean;
	is_verified: boolean;
	is_ironluca: boolean;
	is_banned: boolean;
	last_seen_at: string | null;
	created_at: string;
};

export type Extras = {
	user_id: string;
	instagram: string | null;
	tiktok: string | null;
	x_handle: string | null;
	website: string | null;
	yearly_revenue: number | string | null;
};

export type InboxRow = {
	channel_id: string;
	other_user_id: string | null;
	other_username: string | null;
	other_nickname: string | null;
	other_avatar_url: string | null;
	other_is_verified: boolean | null;
	other_is_staff: boolean | null;
	other_is_ironluca: boolean | null;
	last_body: string | null;
	last_author_id: string | null;
	last_at: string | null;
	unread: boolean | null;
};

export type OpenRequest = {
	channel_id: string;
	user_id: string;
	username: string | null;
	nickname: string | null;
	avatar_url: string | null;
	is_verified: boolean;
	is_staff: boolean;
	is_ironluca: boolean;
	last_body: string | null;
	last_at: string | null;
};

export type DeviceSession = {
	ip: string;
	user_agent: string;
	device_label: string;
	country: string | null;
	first_seen: string;
	last_seen: string;
};

export type SessionCountry = {
	user_id: string;
	country: string | null;
	last_seen: string;
};

export type StaffDetail = {
	email: string | null;
	profile: Profile;
	extras: Extras | null;
	sessions: DeviceSession[];
};

export type ChatMessage = {
	id: string;
	channel_id: string;
	author_id: string;
	body: string;
	created_at: string;
};

export function canModerate(profile: Profile): boolean {
	return (profile.is_staff || profile.is_ironluca) && !profile.is_banned;
}

export function canReach(profile: Profile): boolean {
	return !profile.is_banned && (profile.is_verified || profile.is_staff || profile.is_ironluca);
}

export function showsStaffBadge(profile: {
	is_staff: boolean;
	is_ironluca: boolean;
}): boolean {
	return profile.is_staff || profile.is_ironluca;
}
