export const JOB_OPENINGS = [
	{
		slug: "design",
		title: "Design",
		summary: "Brand, social and campaign visuals for LucaScale clients.",
		body: "You design stills, layouts and visual systems for brands we run on social and Meta Ads. Show finished work, how you take a brief, and the tools you use.",
	},
	{
		slug: "video-editing",
		title: "Video editing",
		summary: "Cuts, pacing and delivery for ads and organic video.",
		body: "You edit short-form and campaign video. Include a CV and links or files that show pacing, captions, sound and finished exports.",
	},
	{
		slug: "community-management",
		title: "Community management",
		summary: "Replies, moderation and day-to-day community care.",
		body: "You keep brand communities clear, fast and on-tone. Tell us how you handle volume, tone and escalation, and share relevant work if you have it.",
	},
	{
		slug: "web-design",
		title: "Web design",
		summary: "Pages and layouts for brand and campaign sites.",
		body: "You design web pages that match a brand and convert. Share live sites or case work, plus how you hand off to development.",
	},
	{
		slug: "development",
		title: "Development (backend and frontend)",
		summary: "Frontend and backend work for LucaScale sites and tools.",
		body: "You build and maintain frontend and backend features. Share repositories or live work, and note the stacks you actually ship with.",
	},
] as const;

export type JobSlug = (typeof JOB_OPENINGS)[number]["slug"];

export type JobOpening = (typeof JOB_OPENINGS)[number];

export type JobApplicationSummary = {
	id: string;
	slug: string;
	title: string;
	createdAt: string;
};

const SLUGS = new Set<string>(JOB_OPENINGS.map((job) => job.slug));

export function isJobSlug(value: string | undefined): value is JobSlug {
	return Boolean(value && SLUGS.has(value));
}

export function jobOpening(slug: string | undefined): JobOpening | null {
	if (!slug) return null;
	return JOB_OPENINGS.find((job) => job.slug === slug) ?? null;
}
