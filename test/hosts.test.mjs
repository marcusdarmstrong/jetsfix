import assert from "node:assert/strict";
import { test } from "node:test";

import { canonicalRedirect, isProduction, legacyPostUrl } from "../src/utils/hosts.ts";

const r = (u) => canonicalRedirect(new URL(u));

test("old Ghost URLs 301 to https://www with path and query intact", () => {
	assert.equal(r("http://www.jetsfix.com/some-post/"), "https://www.jetsfix.com/some-post/");
	assert.equal(r("http://jetsfix.com/some-post/?a=1#x"), "https://www.jetsfix.com/some-post/?a=1#x");
	assert.equal(r("https://jetsfix.com/rss/"), "https://www.jetsfix.com/rss/");
});

test("canonical production URL is served as-is", () => {
	assert.equal(r("https://www.jetsfix.com/some-post/"), null);
});

test("preview mirrors production: bare domain and http go to https://www", () => {
	assert.equal(r("https://jetsfix-preview.com/p/"), "https://www.jetsfix-preview.com/p/");
	assert.equal(r("http://www.jetsfix-preview.com/p/"), "https://www.jetsfix-preview.com/p/");
	assert.equal(r("https://www.jetsfix-preview.com/p/"), null);
});

test("unknown hosts are left alone", () => {
	assert.equal(r("http://localhost:4321/p/"), null);
	assert.equal(r("https://jetsfix.marcus.workers.dev/p/"), null);
});

test("only production is production", () => {
	assert.equal(isProduction(new URL("https://www.jetsfix.com/")), true);
	assert.equal(isProduction(new URL("https://www.jetsfix-preview.com/")), false);
});

test("Disqus thread key stays the old http URL", () => {
	assert.equal(legacyPostUrl("abc"), "http://www.jetsfix.com/abc/");
});

test("auto excerpt joins spans within a block and truncates like Ghost", async () => {
	const { autoExcerpt } = await import("../src/utils/brand.ts");
	const pt = [
		{ _type: "block", children: [{ text: "Welcome to " }, { text: "JetsFix.com" }, { text: ". Links:" }] },
		{ _type: "image" },
		{ _type: "block", children: [{ text: "one two three" }] },
	];
	assert.equal(autoExcerpt(pt), "Welcome to JetsFix.com. Links: one two three");
	assert.equal(autoExcerpt(pt, 3), "Welcome to JetsFix.com.…");
	assert.equal(autoExcerpt(undefined), "");
});

test("the ads preview is its own https host, not an alias", () => {
	assert.equal(r("http://preview.jetsfix.com/p/"), "https://preview.jetsfix.com/p/");
	assert.equal(r("https://preview.jetsfix.com/p/"), null);
	assert.equal(isProduction(new URL("https://preview.jetsfix.com/")), false);
});

test("ads: real on production, test ads on preview.jetsfix.com, none elsewhere", async () => {
	const { adsEnabled, adTest } = await import("../src/utils/ads.ts");
	const u = (s) => new URL(s);
	assert.equal(adsEnabled(u("https://www.jetsfix.com/p/")), true);
	assert.equal(adTest(u("https://www.jetsfix.com/p/")), false);
	assert.equal(adsEnabled(u("https://preview.jetsfix.com/p/")), true);
	assert.equal(adTest(u("https://preview.jetsfix.com/p/")), true);
	assert.equal(adsEnabled(u("https://www.jetsfix-preview.com/p/")), false);
	assert.equal(adsEnabled(u("http://localhost:4321/p/")), false);
});
