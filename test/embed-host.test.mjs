import assert from "node:assert/strict";
import { test } from "node:test";

import {
	EMBED_HOST,
	blockHash,
	buildEmbedDocument,
	embedOriginFor,
	embedPath,
	findHtmlBlock,
	frameAncestorsFor,
	isEmbedHost,
	siteOriginFor,
} from "../src/utils/embed-host.ts";

const u = (s) => new URL(s);
const configured = !EMBED_HOST.includes("CHANGE-ME");

test("the site's own hosts are never the embed host", () => {
	for (const h of [
		"https://www.jetsfix.com/x/",
		"https://jetsfix.com/x/",
		"https://www.jetsfix-preview.com/x/",
		"https://preview.jetsfix.com/x/",
		"http://localhost:4321/x/",
		"https://abc123-jetsfix.example.workers.dev/x/",
	]) {
		assert.equal(isEmbedHost(u(h)), false, h);
	}
});

test("local dev: pages on localhost frame embeds from 127.0.0.1, same port", () => {
	assert.equal(embedOriginFor(u("http://localhost:4321/p/")), "http://127.0.0.1:4321");
	assert.equal(isEmbedHost(u("http://127.0.0.1:4321/html-block/p/k")), true);
	assert.equal(isEmbedHost(u("https://127.0.0.1/html-block/p/k")), false);
	assert.deepEqual(frameAncestorsFor(u("http://127.0.0.1:4321/html-block/p/k")), ["http://localhost:4321"]);
	assert.equal(siteOriginFor(u("http://127.0.0.1:4321/html-block/p/k")), "http://localhost:4321");
});

test("unknown hosts (PR previews) and 127.0.0.1 pages get no embed host", () => {
	assert.equal(embedOriginFor(u("https://abc123-jetsfix.example.workers.dev/p/")), null);
	assert.equal(embedOriginFor(u("http://127.0.0.1:4321/p/")), null);
});

test("production sites frame from the embed host, once it's configured", () => {
	for (const h of ["https://www.jetsfix.com/p/", "https://www.jetsfix-preview.com/p/", "https://preview.jetsfix.com/p/"]) {
		assert.equal(embedOriginFor(u(h)), configured ? `https://${EMBED_HOST}` : null, h);
	}
	assert.equal(isEmbedHost(u(`https://${EMBED_HOST}/html-block/p/k`)), configured);
	assert.equal(isEmbedHost(u(`http://${EMBED_HOST}/html-block/p/k`)), false);
	assert.deepEqual(frameAncestorsFor(u(`https://${EMBED_HOST}/html-block/p/k`)), [
		"https://www.jetsfix.com",
		"https://www.jetsfix-preview.com",
		"https://preview.jetsfix.com",
	]);
});

test("the hash follows html, css and js", async () => {
	const a = await blockHash({ html: "<p>a</p>" });
	assert.match(a, /^[0-9a-f]{16}$/);
	assert.equal(a, await blockHash({ html: "<p>a</p>", css: "", js: "" }));
	assert.notEqual(a, await blockHash({ html: "<p>b</p>" }));
	assert.notEqual(a, await blockHash({ html: "<p>a</p>", css: "p{}" }));
	assert.notEqual(a, await blockHash({ html: "<p>a</p>", js: "1" }));
});

test("embed paths encode the slug and key", () => {
	assert.equal(embedPath("a b", "k/1", "ff"), "/html-block/a%20b/k%2F1?v=ff");
});

test("blocks are found by key, nested or not", () => {
	const content = [
		{ _type: "block", _key: "p1", children: [] },
		{ _type: "htmlBlock", _key: "h1", html: "<b>1</b>" },
		{ _type: "columns", _key: "c", columns: [{ content: [{ _type: "htmlBlock", _key: "h2", html: "2" }] }] },
	];
	assert.equal(findHtmlBlock(content, "h1")?.html, "<b>1</b>");
	assert.equal(findHtmlBlock(content, "h2")?.html, "2");
	assert.equal(findHtmlBlock(content, "p1"), null);
	assert.equal(findHtmlBlock(content, "nope"), null);
	assert.equal(findHtmlBlock(null, "h1"), null);
});

test("the document carries the block's html, css and js, safely closed", () => {
	const doc = buildEmbedDocument(
		{ html: "<blockquote>hi</blockquote>", css: "p{}</style><script>x</script>", js: "a='</script><b>'" },
		"https://www.jetsfix.com",
	);
	assert.match(doc, /^<!doctype html>/);
	assert.match(doc, /<base href="https:\/\/www\.jetsfix\.com\/" target="_top">/);
	assert.match(doc, /<body><blockquote>hi<\/blockquote>/);
	// CSS can't close its <style>, JS can't close its <script>.
	assert.match(doc, /<style>p\{\}<\\\/style><script>x<\/script><\/style>/);
	assert.match(doc, /<script>a='\\x3c\/script><b>'<\/script><\/body>/);
	assert.match(doc, /jetsfix:embed-height/);
});
