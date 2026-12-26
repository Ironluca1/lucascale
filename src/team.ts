const WORKING_WINDOW_MS = 3 * 60 * 1000;

function json(data: unknown, status = 200): Response {
	return new Response(JSON.stringify(data), {
		status,
		headers: {
			"content-type": "application/json; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

type TeamRow = {
	nickname: string | null;
	username: string | null;
	avatar_url: string | null;
	working_at: string | null;
	team_sort: number | null;
};

export function isWorking(workingAt: string | null | undefined, now = Date.now()): boolean {
	if (!workingAt) return false;
	const ts = Date.parse(workingAt);
	if (Number.isNaN(ts)) return false;
	return now - ts <= WORKING_WINDOW_MS;
}

export async function handleTeam(request: Request, env: Env): Promise<Response> {
	if (request.method !== "GET") {
		return json({ error: "Method not allowed" }, 405);
	}

	if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
		return json({ error: "Team is temporarily unavailable." }, 503);
	}

	const url = new URL("/rest/v1/profiles", env.SUPABASE_URL);
	url.searchParams.set("select", "nickname,username,avatar_url,working_at,team_sort");
	url.searchParams.set("show_on_team", "eq.true");
	url.searchParams.set("order", "team_sort.asc.nullslast,nickname.asc");

	const res = await fetch(url, {
		headers: {
			apikey: env.SUPABASE_SECRET_KEY,
			authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
			"user-agent": "lucascale-worker",
		},
	});
	if (!res.ok) {
		console.error("team roster failed", res.status);
		return json({ error: "Could not load the team." }, 502);
	}

	const rows = (await res.json()) as TeamRow[];
	const now = Date.now();
	const members = rows.map((row) => ({
		name: (row.nickname || row.username || "Team").slice(0, 40),
		avatarUrl: row.avatar_url,
		working: isWorking(row.working_at, now),
	}));

	return json({ members });
}
