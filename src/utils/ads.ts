/**
 * Google AdSense, as on the Ghost site: same publisher and the same
 * responsive ad unit. See README "Ads".
 *
 * AdSense only serves on sites approved in the account, so ads load on
 * production (www.jetsfix.com) and on preview.jetsfix.com, a preview host
 * under the approved domain; there they are test ads (data-adtest), which
 * aren't counted or paid. www.jetsfix-preview.com, *.workers.dev and
 * localhost can't serve ads and show a placeholder box per slot instead.
 *
 * Placement is chosen here, not by Google: the slots in AdSlot.astro are the
 * only ads. If AdSense "Auto ads" is on for jetsfix.com, Google adds its own
 * ads anywhere on the page as well; keep it off in the AdSense dashboard.
 */
// .ts extension: also imported by node --test (test/hosts.test.mjs).
import { ADS_PREVIEW, isProduction } from "./hosts.ts";

export const ADSENSE_CLIENT = "ca-pub-2040733818040624";

/** The Ghost site's responsive display unit. */
export const ADSENSE_SLOT = "7545322418";

export function adsEnabled(url: URL): boolean {
	return isProduction(url) || url.hostname === ADS_PREVIEW.canonical;
}

/** Test ads everywhere but production: no impressions or clicks counted. */
export function adTest(url: URL): boolean {
	return !isProduction(url);
}
