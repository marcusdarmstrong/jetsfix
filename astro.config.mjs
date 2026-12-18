import cloudflare from "@astrojs/cloudflare";
import react from "@astrojs/react";
import { d1, r2 } from "@emdash-cms/cloudflare";
import { cloudflareEmail } from "@emdash-cms/cloudflare/plugins/cloudflare-email";
import { defineConfig, fontProviders } from "astro/config";
import emdash from "emdash/astro";
import { Features } from "lightningcss";

export default defineConfig({
	output: "server",
	adapter: cloudflare(),
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		emdash({
			database: d1({ binding: "DB", session: "auto", coalesce: true }),
			storage: r2({ binding: "MEDIA" }),
			// No editor toolbar on public pages: it sat over the post and the
			// Disqus thread. Editing happens in the admin.
			toolbar: false,
			// Sign-in links, recovery and invites. Sends through the EMAIL
			// send_email binding; the sender's domain must be onboarded for
			// Cloudflare Email Sending (README "Email").
			plugins: [
				cloudflareEmail({
					from: { email: "noreply@jetsfix.com", name: "JetsFix" },
				}),
			],
		}),
	],
	fonts: [
		{
			provider: fontProviders.google(),
			name: "Inter",
			cssVariable: "--font-body",
			weights: [400, 500, 600, 700],
			fallbacks: ["sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "JetBrains Mono",
			cssVariable: "--font-mono",
			weights: [400, 500],
			fallbacks: ["monospace"],
		},
	],
	devToolbar: { enabled: false },
	vite: {
		css: {
			lightningcss: {
				// Vite minifies production CSS with Lightning CSS. For targets
				// without light-dark() it rewrites the tokens into
				// --lightningcss-light/--lightningcss-dark variables that switch
				// only on @media (prefers-color-scheme), so the footer theme
				// switcher (which sets color-scheme via :root.light/.dark) did
				// nothing. Keep light-dark() native: tokens.css already has an
				// @supports fallback (light mode) for browsers without it.
				exclude: Features.LightDark,
			},
		},
	},
});
