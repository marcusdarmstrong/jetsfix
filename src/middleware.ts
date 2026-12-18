import { defineMiddleware } from "astro:middleware";

import { adsEnabled } from "./utils/ads";
import { embedHostGate, isEmbedHost, withoutCookies } from "./utils/embed-host";
import { ADS_PREVIEW, PREVIEW, canonicalRedirect, siteFor } from "./utils/hosts";

/**
 * Host policy (see src/utils/hosts.ts).
 *
 * Ghost served http://www.jetsfix.com/<slug>/ — plain HTTP, www canonical,
 * with jetsfix.com 301ing to www. Every one of those URLs must keep working,
 * so known sites 301 http -> https and the bare domain -> www, preserving
 * path and query. Certificates are Cloudflare-managed and renew
 * automatically. jetsfix-preview.com follows the same shape.
 *
 * Anything not indexable (the preview, *.workers.dev, localhost) is a copy of
 * the production content and is kept out of search indexes so it can't
 * compete with jetsfix.com as duplicate content.
 */
export const onRequest = defineMiddleware(async (context, next) => {
	const url = context.url;

	// The embed host (src/utils/embed-host.ts) runs author scripts and
	// serves only those documents. src/worker.ts enforces this first; this is
	// the same check again for `astro dev`, which doesn't run that handler.
	if (isEmbedHost(url)) return embedHostGate(url) ?? withoutCookies(await next());

	const redirect = canonicalRedirect(url);
	if (redirect) return context.redirect(redirect, 301);

	const site = siteFor(url.hostname);

	if (site?.indexable) return next();

	// The ads preview is for viewing; sign in and edit on the main preview,
	// whose origin the passkeys belong to.
	if (site === ADS_PREVIEW && url.pathname.startsWith("/_emdash/admin")) {
		return context.redirect(`https://${PREVIEW.canonical}${url.pathname}${url.search}`, 302);
	}

	if (url.pathname === "/robots.txt") {
		// Where ads run, let AdSense's crawler read pages to match ads; it
		// doesn't index them. Everything else stays out.
		const adsBot = adsEnabled(url) ? "User-agent: Mediapartners-Google\nAllow: /\n\n" : "";
		return new Response(`${adsBot}User-agent: *\nDisallow: /\n`, {
			headers: { "Content-Type": "text/plain; charset=utf-8" },
		});
	}

	const response = await next();
	const headers = new Headers(response.headers);
	headers.set("X-Robots-Tag", "noindex, nofollow");
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
});
