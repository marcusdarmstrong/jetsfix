/**
 * Script-bearing HTML blocks, served from a separate site.
 *
 * EmDash renders an HTML block that has scripts in a sandboxed srcdoc frame
 * without allow-same-origin. That keeps author scripts away from the site,
 * but the sandbox also applies to every frame the embed opens, so those
 * frames lose their own origin too. Third-party widgets break: X's tweet
 * frame (platform.twitter.com) fetches the tweet from an endpoint that only
 * allows https://platform.twitter.com, gets origin "null", and fails CORS.
 *
 * Instead, a post frames each such block from EMBED_HOST, a different site
 * (workers.dev is on the Public Suffix List, so this Worker's workers.dev
 * host doesn't share cookies or same-site status with jetsfix.com). The
 * block's scripts run there with a real origin, so embeds work, and can't
 * touch jetsfix.com's pages, cookies or admin. On that host the Worker
 * serves nothing but these documents (src/middleware.ts).
 *
 * Content comes from the published post (src/pages/html-block/...). A draft
 * seen through an EmDash preview link isn't published, so previews keep
 * EmDash's sandboxed frame.
 */
import { PREVIEW, PRODUCTION, ADS_PREVIEW } from "./hosts.ts";

/** This Worker's workers.dev hostname: Workers & Pages → jetsfix → Settings → Domains & Routes. */
export const EMBED_HOST = "jetsfix.CHANGE-ME.workers.dev";

/** postMessage type an embed document uses to report its height. */
export const EMBED_HEIGHT_MESSAGE = "jetsfix:embed-height";

/** Tall embeds stop growing here and scroll. */
export const EMBED_MAX_HEIGHT = 20_000;

/** Frame permissions: scripts with their own (cross-site) origin; no navigating the post away without a click. */
export const EMBED_FRAME_SANDBOX =
	"allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation";

const SITE_ORIGINS = [PRODUCTION, PREVIEW, ADS_PREVIEW].map((s) => `https://${s.canonical}`);

/**
 * In local dev (astro dev, astro preview) pages are on localhost and embeds
 * on 127.0.0.1, which browsers treat as a separate site. Cloudflare never
 * routes a request for 127.0.0.1 to the Worker, so this can't be reached in
 * production.
 */
const LOCAL_PAGE_HOST = "localhost";
const LOCAL_EMBED_HOST = "127.0.0.1";

/** Whether this request is for the embed host (where only embeds are served). */
export function isEmbedHost(url: URL): boolean {
	if (url.hostname === LOCAL_EMBED_HOST) return url.protocol === "http:";
	return url.protocol === "https:" && url.hostname === EMBED_HOST && !EMBED_HOST.includes("CHANGE-ME");
}

/**
 * What the embed host answers before anything else runs, or null to let the
 * request through: it serves embed documents and robots.txt, and nothing
 * else (no site, no admin, no API: EmDash answers /_emdash/* from its own
 * middleware, ahead of ours, so this runs in the Worker's fetch handler).
 */
export function embedHostGate(url: URL): Response | null {
	if (url.pathname === "/robots.txt") {
		return new Response("User-agent: *\nDisallow: /\n", {
			headers: { "Content-Type": "text/plain; charset=utf-8" },
		});
	}
	if (url.pathname.startsWith("/html-block/")) return null;
	return new Response("Not found", {
		status: 404,
		headers: { "Content-Type": "text/plain; charset=utf-8", "X-Robots-Tag": "noindex" },
	});
}

/** An embed host response, minus any cookie. */
export function withoutCookies(response: Response): Response {
	if (!response.headers.has("Set-Cookie")) return response;
	const headers = new Headers(response.headers);
	headers.delete("Set-Cookie");
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

/**
 * The embed host's origin for a page on `pageUrl`, or null where there is
 * none (PR previews, unknown hosts): those pages keep EmDash's sandbox.
 */
export function embedOriginFor(pageUrl: URL): string | null {
	if (pageUrl.hostname === LOCAL_PAGE_HOST) return `http://${LOCAL_EMBED_HOST}:${pageUrl.port}`;
	if (EMBED_HOST.includes("CHANGE-ME")) return null;
	return SITE_ORIGINS.includes(pageUrl.origin) ? `https://${EMBED_HOST}` : null;
}

/** Pages allowed to frame an embed served at `embedUrl`. */
export function frameAncestorsFor(embedUrl: URL): string[] {
	if (embedUrl.hostname === LOCAL_EMBED_HOST) return [`http://${LOCAL_PAGE_HOST}:${embedUrl.port}`];
	return SITE_ORIGINS;
}

/** Where relative links in an embed point. */
export function siteOriginFor(embedUrl: URL): string {
	if (embedUrl.hostname === LOCAL_EMBED_HOST) return `http://${LOCAL_PAGE_HOST}:${embedUrl.port}`;
	return `https://${PRODUCTION.canonical}`;
}

export interface HtmlBlockFields {
	html: string;
	css?: string;
	js?: string;
}

/** Content hash for the embed URL, so a block's URL changes whenever it does. */
export async function blockHash({ html, css = "", js = "" }: HtmlBlockFields): Promise<string> {
	const data = new TextEncoder().encode(JSON.stringify([html, css, js]));
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	return Array.from(digest.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function embedPath(slug: string, key: string, hash: string): string {
	return `/html-block/${encodeURIComponent(slug)}/${encodeURIComponent(key)}?v=${hash}`;
}

/** The htmlBlock with `_key === key` anywhere in a Portable Text value. */
export function findHtmlBlock(value: unknown, key: string): Record<string, unknown> | null {
	if (Array.isArray(value)) {
		for (const item of value) {
			const found = findHtmlBlock(item, key);
			if (found) return found;
		}
		return null;
	}
	if (!value || typeof value !== "object") return null;
	const node = value as Record<string, unknown>;
	if (node._type === "htmlBlock" && node._key === key) return node;
	for (const child of Object.values(node)) {
		if (child && typeof child === "object") {
			const found = findHtmlBlock(child, key);
			if (found) return found;
		}
	}
	return null;
}

const STYLE_END_RE = /<\/(style)/gi;
const SCRIPT_TAG_RE = /<(?=\/?script[\t\n\f\r />])/gi;
const ATTRIBUTE_RE = /[&"<>]/g;
const ENTITIES: Record<string, string> = { "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" };

const HEIGHT_SCRIPT = `(() => {
	const type = ${JSON.stringify(EMBED_HEIGHT_MESSAGE)};
	const root = document.documentElement;
	const report = () => {
		const overflow = root.scrollHeight > root.clientHeight ? root.scrollHeight : 0;
		const height = Math.max(root.getBoundingClientRect().height, overflow);
		parent.postMessage({ type, height: Math.ceil(height + innerHeight - root.clientHeight) }, "*");
	};
	const observer = new ResizeObserver(report);
	observer.observe(root);
	addEventListener("DOMContentLoaded", () => observer.observe(document.body));
	addEventListener("message", (event) => {
		if (event.source === parent && event.data?.type === type) report();
	});
})();`;

/**
 * The document for one block: the same shape as EmDash's inner frame
 * (base styles, height reporting, the block's CSS, HTML and JS), but served
 * as a page of its own instead of nested in a sandbox.
 */
export function buildEmbedDocument(
	{ html, css = "", js = "" }: HtmlBlockFields,
	siteOrigin: string,
): string {
	const base = `<base href="${siteOrigin.replace(ATTRIBUTE_RE, (c) => ENTITIES[c] ?? c)}/" target="_top">`;
	// color-scheme: the frame's prefers-color-scheme follows the page's
	// (including the footer switcher), and a frame whose document doesn't
	// share the page's scheme gets an opaque canvas: a white box in dark mode.
	const style =
		":root{color-scheme:light dark}body{margin:0;font-family:system-ui,sans-serif;line-height:1.5}";
	return (
		`<!doctype html><html><head><meta charset="utf-8">` +
		`<meta name="viewport" content="width=device-width,initial-scale=1">` +
		`<meta name="robots" content="noindex"><meta name="color-scheme" content="light dark">${base}<title>Embedded content</title>` +
		`<style>${style}</style><script>${HEIGHT_SCRIPT}</script>` +
		(css.trim() ? `<style>${css.replace(STYLE_END_RE, "<\\/$1")}</style>` : "") +
		`</head><body>${html}` +
		(js.trim() ? `<script>${js.replace(SCRIPT_TAG_RE, "\\x3c")}</script>` : "") +
		`</body></html>`
	);
}

/**
 * What a post page tells its HTML blocks: which post they're in (for the
 * embed URL) and whether this is a draft preview (no embed host then).
 * Kept on Astro.locals under a symbol, so it needs no global typing.
 */
export interface EmbedContext {
	slug: string;
	isPreview: boolean;
}

const EMBED_CONTEXT = Symbol.for("jetsfix.embedContext");

export function setEmbedContext(locals: object, context: EmbedContext): void {
	Reflect.set(locals, EMBED_CONTEXT, context);
}

export function getEmbedContext(locals: object): EmbedContext | undefined {
	return Reflect.get(locals, EMBED_CONTEXT) as EmbedContext | undefined;
}
