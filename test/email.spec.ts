import { describe, expect, it } from "vitest";
import {
	isJobsRecipient,
	personalMailboxFor,
	recipientAddress,
} from "../src/email-to-discord";

describe("jobs recipient routing", () => {
	it("matches jobs@ regardless of case or display name", () => {
		expect(isJobsRecipient("jobs@lucascale.xyz")).toBe(true);
		expect(isJobsRecipient("Jobs@LucaScale.xyz")).toBe(true);
		expect(isJobsRecipient("Jobs <jobs@lucascale.xyz>")).toBe(true);
		expect(recipientAddress(" LucaScale Jobs <JOBS@lucascale.xyz> ")).toBe(
			"jobs@lucascale.xyz",
		);
	});

	it("leaves every other inbox on the general email webhook", () => {
		expect(isJobsRecipient("hello@lucascale.xyz")).toBe(false);
		expect(isJobsRecipient("info@lucascale.xyz")).toBe(false);
		expect(isJobsRecipient("jobs+apply@lucascale.xyz")).toBe(false);
		expect(isJobsRecipient("notjobs@lucascale.xyz")).toBe(false);
	});
});

describe("personal mailbox routing", () => {
	const env = {
		DISCORD_TRAEBING_WEBHOOK_URL: "https://discord.example/traebing",
		DISCORD_BOTTIN_WEBHOOK_URL: "https://discord.example/bottin",
	};

	it("matches the two personal inboxes, including the umlaut spelling", () => {
		expect(personalMailboxFor("Luca Treabing <LUCA.TREABING@lucascale.xyz>", env)?.username).toBe(
			"Luca Träbing",
		);
		expect(personalMailboxFor("luca.traebing@lucascale.xyz", env)?.username).toBe(
			"Luca Träbing",
		);
		expect(personalMailboxFor("luca.träbing@lucascale.xyz", env)?.missing).toBe(
			"DISCORD_TRAEBING_WEBHOOK_URL",
		);
		expect(personalMailboxFor("Luca Bottin <luca.bottin@lucascale.xyz>", env)?.username).toBe(
			"Luca Bottin",
		);
	});

	it("leaves former short staff addresses on the general webhook", () => {
		expect(personalMailboxFor("bottin@lucascale.xyz", env)).toBeNull();
		expect(personalMailboxFor("traebing@lucascale.xyz", env)).toBeNull();
		expect(personalMailboxFor("hello@lucascale.xyz", env)).toBeNull();
	});
});
