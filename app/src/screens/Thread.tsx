import { useParams } from "react-router-dom";
import { Conversation } from "./Conversation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function Thread() {
	const { channelId = "" } = useParams();
	if (!UUID.test(channelId)) {
		return (
			<section className="panel">
				<h1>Conversation</h1>
				<p className="form-error">That conversation isn't available.</p>
			</section>
		);
	}
	return <Conversation channelId={channelId} />;
}
