/// <reference types="vite/client" />

interface TurnstileApi {
	render: (
		element: HTMLElement,
		options: {
			sitekey: string;
			callback?: (token: string) => void;
			"expired-callback"?: () => void;
			"error-callback"?: () => void;
		},
	) => string;
	remove: (widgetId: string) => void;
}

interface Window {
	turnstile?: TurnstileApi;
	lucascaleDesktop?: {
		platform: string;
		notifySession: (payload: unknown) => void;
	};
}
