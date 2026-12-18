import handler, { createScheduledHandler, PluginBridge } from "@emdash-cms/cloudflare/worker";

import { embedHostGate, isEmbedHost, withoutCookies } from "./utils/embed-host";

export { PluginBridge };

export default {
	...handler,
	// The embed host serves HTML-block documents and nothing else. Checked
	// here, ahead of Astro, because EmDash answers /_emdash/* (admin, API,
	// sign-in) from its own middleware before ours runs.
	async fetch(request, env, ctx) {
		const url = new URL(request.url);
		if (isEmbedHost(url)) {
			return embedHostGate(url) ?? withoutCookies(await handler.fetch(request, env, ctx));
		}
		return handler.fetch(request, env, ctx);
	},
	scheduled: createScheduledHandler(),
} satisfies ExportedHandler<Env>;
