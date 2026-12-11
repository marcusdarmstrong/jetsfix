/**
 * Google AdSense, as on the Ghost site: same publisher and the same
 * responsive ad unit. See README "Ads".
 *
 * Ads only load on production (www.jetsfix.com): the preview and localhost
 * aren't approved sites for this publisher, so they show a placeholder box
 * where each ad would go.
 *
 * Placement is chosen here, not by Google: the slots in AdSlot.astro are the
 * only ads. If AdSense "Auto ads" is on for jetsfix.com, Google adds its own
 * ads anywhere on the page as well; keep it off in the AdSense dashboard.
 */
import { isProduction } from "./hosts";

export const ADSENSE_CLIENT = "ca-pub-2040733818040624";

/** The Ghost site's responsive display unit. */
export const ADSENSE_SLOT = "7545322418";

export function adsEnabled(url: URL): boolean {
	return isProduction(url);
}
