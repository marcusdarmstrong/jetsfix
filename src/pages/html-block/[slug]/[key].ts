/**
 * One script-bearing HTML block of a published post, as its own document,
 * for framing from the embed host (see src/utils/embed-host.ts).
 *
 * Only ever served on the embed host: on jetsfix.com this would run author
 * scripts with the site's origin.
 */
import { htmlBlockFields } from "@emdash-cms/admin/html-block";
import type { APIRoute } from "astro";
import { decodeSlug, getEmDashEntry } from "emdash";

import {
	blockHash,
	buildEmbedDocument,
	findHtmlBlock,
	frameAncestorsFor,
	isEmbedHost,
	siteOriginFor,
} from "../../../utils/embed-host";

export const prerender = false;

const notFound = () =>
	new Response("Not found", {
		status: 404,
		headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
	});

export const GET: APIRoute = async ({ params, url }) => {
	if (!isEmbedHost(url)) return notFound();

	const slug = decodeSlug(params.slug);
	const key = params.key;
	if (!slug || !key) return notFound();

	const { entry, isPreview } = await getEmDashEntry("posts", slug);
	// Published content only: the embed host never sees preview tokens or
	// sessions, so this is a guard, not an expected path.
	if (!entry || isPreview) return notFound();

	const block = findHtmlBlock(entry.data.content, key);
	if (!block) return notFound();

	const fields = htmlBlockFields(block);
	if (!fields.isolated) return notFound();

	// The page links ?v=<hash of the block>. When it matches, the URL's
	// content can never change, so cache it for good; otherwise (a page
	// rendered before an edit) serve the current block uncached.
	const fresh = url.searchParams.get("v") === (await blockHash(fields));

	return new Response(buildEmbedDocument(fields, siteOriginFor(url)), {
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			// Also stops EmDash adding X-Frame-Options: SAMEORIGIN.
			"Content-Security-Policy": `frame-ancestors ${frameAncestorsFor(url).join(" ")}`,
			"X-Robots-Tag": "noindex, nofollow",
			"Cache-Control": fresh ? "public, max-age=31536000, immutable" : "no-store",
		},
	});
};
