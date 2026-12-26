import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuth } from "./auth";
import { hasDiscordConnectToken } from "./discord-connect";
import { rememberJobsReturnPath, takeJobsReturnPath } from "./return-path";
import { Community } from "./screens/Community";
import { Connect } from "./screens/Connect";
import { Emails } from "./screens/Emails";
import { Inbox } from "./screens/Inbox";
import { JobApply } from "./screens/JobApply";
import { Jobs } from "./screens/Jobs";
import { Login } from "./screens/Login";
import { Person } from "./screens/Person";
import { ProfilePage } from "./screens/Profile";
import { ResetPassword } from "./screens/ResetPassword";
import { Shell } from "./screens/Shell";
import { Staff } from "./screens/Staff";
import { StaffDetail } from "./screens/StaffDetail";
import { Thread } from "./screens/Thread";
import { Welcome } from "./screens/Welcome";
import { canModerate } from "./types";
import { AuthFrame, Loading } from "./ui";

function Boot() {
	const { ready, session, profileLoaded } = useAuth();
	const location = useLocation();
	const pending =
		location.search.includes("code=") || location.hash.includes("access_token");
	if (!ready || (session && !profileLoaded)) {
		return (
			<AuthFrame>
				<Loading label={pending ? "Signing you in" : "Loading"} />
			</AuthFrame>
		);
	}
	return null;
}

function Gate() {
	const { session, profile, profileLoaded, passwordRecovery } = useAuth();
	const location = useLocation();
	const next = rememberJobsReturnPath(location.search);
	const booting = Boot();
	if (booting) return booting;
	if (passwordRecovery) return <ResetPassword />;
	if (!session) return <Login />;
	if (!profileLoaded) return null;
	if (!profile) return <MissingProfile />;
	if (!profile.username) return <Navigate to="/welcome" replace />;
	if (hasDiscordConnectToken()) return <Navigate to="/connect" replace />;
	if (next) {
		takeJobsReturnPath(location.search);
		window.location.replace(next);
		return null;
	}
	return <Navigate to="/jobs" replace />;
}

function WelcomeGate() {
	const { session, profile, profileLoaded } = useAuth();
	const booting = Boot();
	if (booting) return booting;
	if (!session) return <Navigate to="/" replace />;
	if (!profile) return <MissingProfile />;
	if (profile.username) {
		return <Navigate to={hasDiscordConnectToken() ? "/connect" : "/jobs"} replace />;
	}
	if (!profileLoaded) return null;
	return <Welcome />;
}

function RequireAccount() {
	const { session, profile, profileLoaded, signOut, passwordRecovery } = useAuth();
	const booting = Boot();
	if (booting) return booting;
	if (passwordRecovery) return <ResetPassword />;
	if (!session) return <Navigate to="/" replace />;
	if (!profile) return <MissingProfile />;
	if (!profile.username) return <Navigate to="/welcome" replace />;
	if (profile.is_banned) {
		return (
			<AuthFrame>
				<section className="gate-card">
					<h1>Account suspended</h1>
					<p className="gate-switch">You can sign out. Messaging stays closed.</p>
					<button type="button" className="continue" onClick={() => void signOut()}>
						Sign out
					</button>
				</section>
			</AuthFrame>
		);
	}
	if (!profileLoaded) return null;
	return <Shell />;
}

function StaffOnly({ children }: { children: ReactNode }) {
	const { profile } = useAuth();
	if (!profile) return null;
	if (!canModerate(profile)) return <Navigate to="/jobs" replace />;
	return children;
}

function OwnerOnly({ children }: { children: ReactNode }) {
	const { profile } = useAuth();
	if (!profile) return null;
	if (!profile.is_ironluca || profile.is_banned) return <Navigate to="/jobs" replace />;
	return children;
}

function MissingProfile() {
	const { refreshProfile, signOut } = useAuth();
	return (
		<AuthFrame>
			<section className="gate-card">
				<h1>Profile unavailable</h1>
				<p className="gate-switch">We couldn't load your profile.</p>
				<button type="button" className="continue" onClick={() => void refreshProfile()}>
					Try again
				</button>
				<button type="button" className="text-button" onClick={() => void signOut()}>
					Sign out
				</button>
			</section>
		</AuthFrame>
	);
}

export function App() {
	return (
		<Routes>
			<Route path="/" element={<Gate />} />
			<Route path="/connect" element={<Connect />} />
			<Route path="/welcome" element={<WelcomeGate />} />
			<Route element={<RequireAccount />}>
				<Route path="/jobs" element={<Jobs />} />
				<Route path="/jobs/:slug" element={<JobApply />} />
				<Route path="/inbox" element={<StaffOnly><Inbox /></StaffOnly>} />
				<Route path="/inbox/:channelId" element={<StaffOnly><Thread /></StaffOnly>} />
				<Route path="/community" element={<StaffOnly><Community /></StaffOnly>} />
				<Route path="/profile" element={<StaffOnly><ProfilePage /></StaffOnly>} />
				<Route path="/u/:username" element={<StaffOnly><Person /></StaffOnly>} />
				<Route path="/emails" element={<OwnerOnly><Emails /></OwnerOnly>} />
				<Route path="/staff" element={<StaffOnly><Staff /></StaffOnly>} />
				<Route path="/staff/:userId" element={<StaffOnly><StaffDetail /></StaffOnly>} />
			</Route>
			<Route path="*" element={<Navigate to="/" replace />} />
		</Routes>
	);
}
