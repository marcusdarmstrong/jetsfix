/**
 * JetsFix branding carried over from the Ghost (Casper) theme.
 *
 * Images stay where Ghost had them: the logo is ours (served from
 * public/logo.png), the header photo and author avatars are hotlinks, exactly
 * as on the old site.
 */

/** Ghost's /content/images/2017/04/icon.png, now public/logo.png (white made
 * transparent so it works on the dark theme). */
export const LOGO = { src: "/logo.png", width: 38, height: 41 };

/** Ghost's blog cover: the full-width photo behind the homepage title. */
export const HERO_IMAGE =
	"https://static.clubs.nfl.com/image/private/t_editorial_landscape_12_desktop/jets/c6kbhvviiituc1u5arx1";

/**
 * Ghost user profile images, keyed by byline slug (= Ghost user slug).
 * Site Admin's Ghost avatar was the logo icon as a white-backed JPG on
 * Twitter; the transparent logo is the same picture and works in dark mode.
 */
export const AUTHOR_AVATARS: Record<string, string> = {
	site: LOGO.src,
	brian: "https://www.gravatar.com/avatar/5e36316489fccb4159ec8e15299b9814?s=250&d=mm&r=x",
};

export const TWITTER_HANDLE = "jetsfix";

/** The Ghost theme's footer line. */
export function footerCredit(year: number): string {
	return `JetsFix © ${year}, some images © the New York Jets ${year}`;
}

interface PtSpan {
	_type?: string;
	text?: string;
}
interface PtBlock {
	_type?: string;
	children?: PtSpan[];
}

/**
 * Ghost-style automatic excerpt: the first `words` words of the post's text.
 * Used when a post has no hand-written excerpt (none of the imported ones do).
 */
export function autoExcerpt(content: unknown, words = 33): string {
	if (!Array.isArray(content)) return "";
	const out: string[] = [];
	for (const block of content as PtBlock[]) {
		if (block?._type !== "block" || !Array.isArray(block.children)) continue;
		// Join a block's spans first: a link or bold run is its own span, and
		// "JetsFix.com" + "." must not become "JetsFix.com .".
		const text = block.children.map((s) => (typeof s?.text === "string" ? s.text : "")).join("");
		for (const w of text.split(/\s+/)) {
			if (!w) continue;
			out.push(w);
			if (out.length >= words) return `${out.join(" ")}…`;
		}
	}
	return out.join(" ");
}

/**
 * The first image in a post's body, for a post with no featured image (none
 * of the imported ones have one; most open with a GIF or photo). Imported
 * images are hotlinks, so this is a plain URL, not an EmDash media object.
 */
export function leadImage(content: unknown): { src: string; alt: string } | undefined {
	if (!Array.isArray(content)) return undefined;
	for (const block of content as Array<{
		_type?: string;
		alt?: unknown;
		asset?: { url?: unknown };
	}>) {
		if (block?._type !== "image") continue;
		const src = block.asset?.url;
		if (typeof src === "string" && /^https?:\/\//.test(src)) {
			return { src, alt: typeof block.alt === "string" ? block.alt : "" };
		}
	}
	return undefined;
}
