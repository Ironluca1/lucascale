import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import {
	createContext,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
} from "react";
import { clearPending, pendingFromMetadata, readPending } from "./signup";
import type { Profile, PublicConfig } from "./types";

type AuthValue = {
	config: PublicConfig | null;
	client: SupabaseClient | null;
	session: Session | null;
	profile: Profile | null;
	ready: boolean;
	profileLoaded: boolean;
	passwordRecovery: boolean;
	clearPasswordRecovery: () => void;
	refreshProfile: () => Promise<void>;
	signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

const profileColumns =
	"id, username, nickname, avatar_url, is_staff, is_verified, is_ironluca, is_banned, last_seen_at, created_at";

function sessionChanged(current: Session | null, next: Session | null): boolean {
	if (!current && !next) return false;
	if (!current || !next) return true;
	return (
		current.user.id !== next.user.id ||
		current.access_token !== next.access_token ||
		current.refresh_token !== next.refresh_token
	);
}

async function loadProfile(client: SupabaseClient, userId: string): Promise<Profile | null> {
	const { data, error } = await client
		.from("profiles")
		.select(profileColumns)
		.eq("id", userId)
		.maybeSingle();
	if (error) return null;
	return data as Profile | null;
}

async function loadOrClaim(
	client: SupabaseClient,
	session: Session,
): Promise<Profile | null> {
	const row = await loadProfile(client, session.user.id);
	if (!row || row.username) {
		if (row?.username) clearPending();
		return row;
	}
	const pending = readPending() ?? pendingFromMetadata(session.user.user_metadata);
	if (!pending) return row;
	const { error } = await client.rpc("claim_username", {
		p_username: pending.username,
		p_nickname: pending.nickname,
	});
	if (error) return row;
	clearPending();
	return loadProfile(client, session.user.id);
}

export function AuthProvider({ children }: { children: ReactNode }) {
	const [config, setConfig] = useState<PublicConfig | null>(null);
	const [client, setClient] = useState<SupabaseClient | null>(null);
	const [session, setSession] = useState<Session | null>(null);
	const [profile, setProfile] = useState<Profile | null>(null);
	const [ready, setReady] = useState(false);
	const [profileLoaded, setProfileLoaded] = useState(false);
	const [passwordRecovery, setPasswordRecovery] = useState(false);
	const sessionRef = useRef<Session | null>(null);
	sessionRef.current = session;
	const userId = session?.user.id ?? null;

	useEffect(() => {
		const stop = { current: false, unsub: () => {} };
		void (async () => {
			try {
				const response = await fetch("/api/public-config");
				const body = (await response.json()) as PublicConfig;
				if (stop.current) return;
				setConfig(body);
				if (!body.supabaseUrl || !body.supabasePublishableKey) return;

				const supabase = createClient(body.supabaseUrl, body.supabasePublishableKey, {
					auth: {
						persistSession: true,
						autoRefreshToken: true,
						detectSessionInUrl: true,
						flowType: "pkce",
					},
				});
				if (stop.current) return;
				setClient(supabase);
				const { data } = await supabase.auth.getSession();
				if (stop.current) return;
				setSession(data.session);

				const { data: subscription } = supabase.auth.onAuthStateChange((event, next) => {
					if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
					// Tab focus re-emits SIGNED_IN for the same session. Keep the current
					// object so the business app does not remount and drop form state.
					setSession((current) => (sessionChanged(current, next) ? next : current));
				});
				stop.unsub = () => subscription.subscription.unsubscribe();
			} finally {
				if (!stop.current) setReady(true);
			}
		})();

		return () => {
			stop.current = true;
			stop.unsub();
		};
	}, []);

	useEffect(() => {
		if (!client) return;
		if (!userId) {
			setProfile(null);
			setProfileLoaded(true);
			return;
		}
		const current = sessionRef.current;
		if (!current) return;
		let cancelled = false;
		setProfileLoaded(false);
		void loadOrClaim(client, current).then((row) => {
			if (cancelled) return;
			setProfile(row);
			setProfileLoaded(true);
		});
		return () => {
			cancelled = true;
		};
	}, [client, userId]);

	const value = useMemo<AuthValue>(
		() => ({
			config,
			client,
			session,
			profile,
			ready,
			profileLoaded,
			passwordRecovery,
			clearPasswordRecovery: () => setPasswordRecovery(false),
			refreshProfile: async () => {
				if (!client || !session) return;
				setProfile(await loadProfile(client, session.user.id));
				setProfileLoaded(true);
			},
			signOut: async () => {
				await client?.auth.signOut();
				setProfile(null);
				setSession(null);
				setPasswordRecovery(false);
			},
		}),
		[client, config, passwordRecovery, profile, profileLoaded, ready, session],
	);

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
	const value = useContext(AuthContext);
	if (!value) throw new Error("AuthProvider missing");
	return value;
}
