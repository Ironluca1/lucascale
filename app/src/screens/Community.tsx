import { Navigate } from "react-router-dom";
import { useAuth } from "../auth";
import { canReach, GENERAL_CHANNEL_ID } from "../types";
import { Conversation } from "./Conversation";

export function Community() {
	const { profile } = useAuth();
	if (!profile) return null;
	if (!canReach(profile)) return <Navigate to="/jobs" replace />;
	return (
		<Conversation
			channelId={GENERAL_CHANNEL_ID}
			heading="Community"
			hint="For verified businesses. Swap what's working, ask for a second look, and share the socials you want found."
		/>
	);
}
