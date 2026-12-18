# jetsfix.com

JetsFix on [EmDash](https://github.com/emdash-cms/emdash) (Astro) running on
Cloudflare Workers, with content in D1 and media in R2. This repo is the
source of truth for the **site** — code, schema, config, and deploy
pipeline. **Posts live in D1**, written through the EmDash admin, and are
backed up nightly (see [Backups](#backups)).

Replaces the Ghost 0.11 / SQLite / nginx box on GCP (`104.196.124.191`).

| | Old | New |
|---|---|---|
| App | Ghost 0.11.x | EmDash 1.4 (Astro 7) |
| Runtime | node behind nginx, single GCP VM | Cloudflare Worker (Workers Paid) |
| Database | SQLite file on the VM | D1 (`jetsfix`), Time Travel + nightly dumps |
| Media | `content/images` on the VM | R2 (`jetsfix-media`) |
| TLS | none (HTTP only) | Cloudflare-managed, auto-renewing |
| Deploys | ssh | merge to `main` → Cloudflare Workers Builds |

## Layout

```
astro.config.mjs        EmDash integration (D1 + R2 bindings)
wrangler.jsonc          Worker config: name, domain, bindings, cron
seed/seed.json          Schema: collections, fields, menus, widgets, redirects
src/pages/[slug].astro  Post page, served at Ghost's /:slug/ URLs
src/components/LegacyHtmlBlock.astro  Renders Ghost-era embeds verbatim
src/middleware.ts       http→https, apex→www, noindex for non-prod hosts
migration/              Ghost → EmDash importer, content-loss + URL checks
.github/workflows/      ci (PRs + main), backup (nightly)
```

## URL compatibility (hard requirement)

Ghost served `http://www.jetsfix.com/:slug/`. The new site keeps every path:

- Posts render at `/:slug/` directly (canonical, with the trailing slash).
  `/:slug` also works. Slugs are imported unchanged; the importer aborts a
  post if EmDash would alter its slug.
- `http://` → `https://` and `jetsfix.com` → `www.jetsfix.com` are 301s that
  keep the path (`src/middleware.ts`, hosts in `src/utils/hosts.ts`). The
  preview mirrors this: `jetsfix-preview.com` → `www.jetsfix-preview.com`.
- Ghost-only URLs redirect (seed `redirects`): `/rss/` → `/rss.xml`,
  `/:slug/amp/` → `/:slug/`, `/author/*`, `/page/N/` and Ghost's empty
  default tag `/tag/getting-started/` → `/posts`.
- Links inside posts to `jetsfix.com` are rewritten to site-relative paths.

`migration/verify-urls.mjs` proves this before cutover (see below).

## Dependency updates

[Renovate](https://docs.renovatebot.com/) (`renovate.json`) opens grouped
PRs weekly (Monday morning, Eastern), waiting 3 days after each npm
release: EmDash, Astro, React, Cloudflare tooling, GitHub Actions and Node
each update as one PR; lockfile maintenance runs monthly. Nothing
automerges: merging to `main` deploys, and an EmDash upgrade migrates the
production database on its first request (its PRs say so). Pending
updates are listed on the "Dependency Dashboard" issue.

## Local development

```bash
npm install
npm run dev            # http://localhost:4321, admin at /_emdash/admin
npm test               # migration converter tests
```

To get real content locally, run the import against the dev server (no
token needed on localhost):

```bash
npm run migrate:convert -- --db ~/Downloads/ghost.db --out migration/out
npm run migrate:import  -- --url http://localhost:4321 --out migration/out
```

## One-time setup

Deploys happen only from GitHub: Cloudflare **Workers Builds** watches `main`
and deploys every merge. GitHub Actions runs CI on PRs and the nightly
backup. All Cloudflare resources are provisioned by hand and pinned by ID in
`wrangler.jsonc`, so a deploy never creates anything.

1. **Cloudflare account** on Workers Paid ($5/mo). The Worker is ~5 MB
   gzipped — over the free plan's 3 MB cap.
2. **Zone** `jetsfix-preview.com` active (later `jetsfix.com` too — see
   [Cutover](#cutover)), with no existing records on the apex or `www`.
3. **Resources** (pin new IDs in `wrangler.jsonc`):

   | Type | Name | ID |
   |---|---|---|
   | Worker | `jetsfix` | — |
   | D1 | `jetsfix` (Eastern North America) | `9316f585-ef16-4c70-8e40-326220f90450` |
   | KV | `jetsfix-session` | `d6948afc23a4438ebada734c660b3286` |
   | R2 | `jetsfix-media` | by name |
   | R2 | `jetsfix-backups` (lifecycle: expire after 365 days) | by name |

4. **Workers Builds** on the `jetsfix` Worker: repo
   `marcusdarmstrong/jetsfix`, production branch `main`, build command
   `npm run build`, deploy command `npx wrangler deploy`. Non-production
   branch builds are on: each PR gets a preview, which uses the
   *production* D1 database, sessions and media (`previews` in
   `wrangler.jsonc`). Node comes from `.node-version`; no build variable
   is needed.
5. **Worker secret** `EMDASH_ENCRYPTION_KEY` (Worker → Settings → Variables
   and Secrets, type Secret), from `npx emdash secrets generate`. Keep a copy
   in your password manager. Deploys never remove secrets.
6. **Backup credentials** — GitHub `production` environment secrets:
   `EMDASH_BACKUP_TOKEN` (EmDash admin → Settings → API tokens, export
   scope), `R2_ACCESS_KEY_ID` + `R2_SECRET_ACCESS_KEY` (R2 → Manage API
   tokens, Object Read & Write on `jetsfix-backups` only) and
   `CLOUDFLARE_ACCOUNT_ID`; repo variable
   `SITE_URL` (the site to back up).
7. **GitHub:** protect `main` and require the CI check, so Workers Builds
   only ever sees green commits.

### Database migrations

EmDash's core migrations run automatically on the first request after a
deploy (`auto` mode). Two cases need `emdash migrate` run by hand with a
D1:Edit token (see the [EmDash docs](https://docs.emdashcms.com/deployment/core-migrations/)):

- **Stuck lock** — a request that stops mid-migration (e.g. the very first
  one on an empty database) leaves the lock held and the site answers 503
  "Database migrations are required". Run
  `npx emdash migrate --status --wrangler-config wrangler.jsonc`, confirm the
  target, then `--take-over-lock <id>`.
- **Large content migrations** — with ~10k posts, a migration that rewrites
  every entry exceeds what a request may do; the site 503s until
  `npx emdash migrate --wrangler-config wrangler.jsonc` is run.

Keep the token in a gitignored `.env.migrate` and load it only for the
command: `(set -a && . ./.env.migrate && set +a && npx emdash migrate ...)`.
Build first (`npm run build`) — the command reads `.emdash/migrations.json`.

### Email

EmDash sends sign-in links, account recovery and invites through
Cloudflare Email Sending (`cloudflareEmail()` in `astro.config.mjs`, the
`EMAIL` `send_email` binding in `wrangler.jsonc`), from
`noreply@jetsfix.com`. `jetsfix.com` is onboarded for sending in the
Cloudflare dashboard, which added its SPF, DKIM and MX records. Passkeys are still the normal sign-in;
email is the way back in for someone without a passkey for this origin
(login page "email link", or Users → *user* → Send recovery link). Admin →
Settings → Email has a test send.

## Preview launch (www.jetsfix-preview.com)

Ghost keeps serving jetsfix.com untouched while the editor tries EmDash.
The preview sends `X-Robots-Tag: noindex` and a blocking `robots.txt`, so it
can't compete with jetsfix.com in search.

1. Merge to `main`. Visit `https://www.jetsfix-preview.com/_emdash/admin` and
   complete the setup wizard — **you** create the admin account (passkey).
2. Create an API token in the admin (Settings → API tokens, admin scope).
3. Import:
   ```bash
   scp gcp-box:/path/to/ghost/content/data/ghost.db /tmp/ghost.db   # fresh copy
   npm run migrate:convert -- --db /tmp/ghost.db --out migration/out
   npm run migrate:check-text -- /tmp/ghost.db migration/out/posts.ndjson   # expect "lost: 0"
   EMDASH_TOKEN=... npm run migrate:import -- --url https://www.jetsfix-preview.com --out migration/out
   ```
   Re-running `import` is safe: finished entries are skipped, half-finished
   ones (created but not yet published) are completed.
4. Verify every old URL resolves on the preview:
   ```bash
   npm run migrate:verify-urls -- --base https://www.jetsfix-preview.com \
     --urls migration/out/urls.txt --sitemap http://www.jetsfix.com/sitemap.xml
   ```
5. Invite the editor from the admin (Users). Passkeys are bound to the
   origin, so accounts made on the preview will need a new passkey on
   www.jetsfix.com after cutover. If Disqus "Trusted Domains" is in use, add
   `www.jetsfix-preview.com`.

The preview is a snapshot: posts published on Ghost after the import aren't
on it. That's fine for evaluation; cutover re-imports from scratch.

## Cutover

Plan for a quiet window (not a game day). Ghost stays up until DNS has
fully moved, so rollback is "point DNS back".

1. **Prepare the zone (days ahead, no traffic impact):** add `jetsfix.com`
   to Cloudflare, let it import the existing DNS records, confirm they match
   Namecheap (A records → `104.196.124.191`), then switch the nameservers at
   Namecheap to Cloudflare's. Traffic still goes to the GCP box.
2. **Pre-load production (days ahead, no freeze):** create the production
   D1 database (e.g. `jetsfix-prod`, pinned by ID — or reuse the preview's),
   run `emdash migrate`, deploy, run the setup wizard, then do the full
   import from a fresh `ghost.db` copy (Preview launch steps 2–4). Note the
   time you copied `ghost.db` — it is the `--changed-since` value below. The
   import runs at ~1.3 posts/s (~2 h for everything), which is why it
   happens before the freeze.
3. **Freeze Ghost and catch up (minutes):** ask the editor to stop publishing
   and editing in Ghost. Copy `ghost.db` again, `convert`, then
   ```bash
   EMDASH_TOKEN=... npm run migrate:import -- --url https://www.jetsfix-preview.com \
     --out migration/out --changed-since <time of the step-2 copy>
   ```
   This creates posts published since step 2, publishes former drafts with
   Ghost's publish date, unpublishes posts unpublished in Ghost, and resends
   content for posts edited in Ghost since step 2 (overwriting any EmDash
   edits to those posts). Deleted Ghost posts are not removed. Re-run
   `verify-urls` with the live sitemap.
4. **Switch the Worker to production** (PR to `main`):
   - `routes`: add `www.jetsfix.com` and `jetsfix.com`, both
     `custom_domain: true`. Keep `www.jetsfix-preview.com` until step 5.
   - `vars.EMDASH_SITE_URL`: `https://www.jetsfix.com`
   - Workers Builds needs no change; the deploy picks up the new routes.

   Attaching the custom domains replaces the old A records (non-interactive
   wrangler overrides conflicting DNS records) and issues the certificate
   (auto-renewing). Rollback is re-adding the proxied A records to
   `104.196.124.191` after detaching the domains from the Worker.

   **Passkeys stop working at this deploy:** they're bound to
   `EMDASH_SITE_URL`, and there's no email provider for sign-in links.
   Everyone must be signed in at `https://www.jetsfix-preview.com/_emdash/admin`
   *before* the merge, then use Settings → General → **Continue on
   www.jetsfix.com** (a 5-minute single-use link) and add a passkey there.
   Once everyone has, drop the jetsfix-preview.com routes.
5. **Verify** against production: `verify-urls` with
   `--base https://www.jetsfix.com`, and spot-check `http://www.jetsfix.com/<slug>/`
   and `http://jetsfix.com/<slug>/` 301 to `https://www.jetsfix.com/<slug>/`.
6. **Search Console:** add the `https://www.jetsfix.com` property and submit
   `/sitemap.xml`.
7. Keep the GCP box (stopped) for a couple of weeks, then delete it.

## Backups

- **D1 Time Travel:** point-in-time restore for the last 30 days
  (`npx wrangler d1 time-travel restore jetsfix --timestamp=...`).
- **Nightly site export:** `.github/workflows/backup.yml` runs
  `emdash site export` through the site's API (content, revision history,
  settings, media — no users or secrets) and writes the package to
  `r2://jetsfix-backups/site/`. It deliberately avoids `wrangler d1 export`,
  which makes the database unavailable while it runs. Restore into an
  empty site with `npx emdash site import <file> --url <site> --analyze`,
  review the plan, then `--plan sha256:<digest> --confirm`. The package
  contains author and commenter emails — treat it like a database backup.
- Media in R2 is small (a logo and one featured image); post images are
  hotlinks to Giphy/Twitter/Imgur as they were on Ghost.

## What the importer does with Ghost content

Ghost 0.11 stored Markdown plus its rendered HTML. The importer converts the
**rendered HTML** (what readers saw) to EmDash's Portable Text with EmDash's
own converter, after pulling out embeds that converter would drop:

| Ghost content | Count | Becomes |
|---|---|---|
| Tweets | ~1,580 | verbatim embed block (+ widgets.js) |
| Giphy iframes | ~2,800 | plain GIF image |
| YouTube | 82 | native EmDash YouTube embed |
| StrawPoll / poll-maker / quiz / Imgur / Polldaddy | ~500 | verbatim embed block, script kept with its markup |
| MockDraftable and other iframes | ~320 | verbatim embed block |

`migration/check-text.mjs` compares the words in every Ghost post with the
converted result; the last run lost 0 of 2.3M words.

## HTML blocks with scripts (embed host)

EmDash runs an HTML block that has scripts (an "isolated" block) in a
sandboxed frame with no origin. Third-party widgets can't work there: the
sandbox also strips the origin from the frames they open, so X's tweet frame,
for one, is refused its own data (CORS) and readers get a bare blockquote.

So posts frame each such block from this Worker's **workers.dev** hostname
instead (`EMBED_HOST` in `src/utils/embed-host.ts`), at
`/html-block/<slug>/<block key>?v=<content hash>`. workers.dev is on the
Public Suffix List, so that host is a different *site* from jetsfix.com: the
block's scripts run with a real origin, so embeds work, but can't reach
jetsfix.com's pages, cookies or admin. On that host the Worker serves only
these documents and `robots.txt`, checked in `src/worker.ts` before EmDash's
middleware (which would otherwise answer `/_emdash/*` there), and never sets
a cookie. Pages that have no embed host (draft previews, PR previews) keep
EmDash's sandbox. Locally, pages on `localhost:<port>` frame embeds from
`127.0.0.1:<port>`; run `astro preview --host 0.0.0.0` so both resolve.

Don't serve `/html-block/` on a jetsfix.com host, and don't make the embed
host a subdomain of jetsfix.com: either would run author scripts as the site.

## Carried over from the Ghost theme

- **Disqus comments** (shortname `jetsfix`). The old theme keyed threads by
  the post's exact `http://www.jetsfix.com/<slug>/` URL, and
  `DisqusThread.astro` passes that same string, so existing threads show up
  unchanged. During the preview, comments posted on www.jetsfix-preview.com go
  into the real threads; if Disqus "Trusted Domains" is set, add the preview
  domain there.
- **favicon.ico.**
- **Google AdSense** — same publisher (`ca-pub-2040733818040624`) and
  responsive unit (`7545322418`), and `public/ads.txt`. See [Ads](#ads).

## Ads

The site picks where ads go; Google doesn't. Each placement is an
`AdSlot` (`src/components/AdSlot.astro`), labelled "Advertisement":

- **Posts:** one after the body, before Share and the comments; and on
  desktop (≥1100px) a 160×600 in the left meta rail, under Author /
  Published / Reading time, that sticks below the header while you read.
  A unit is only requested if it's visible when the page loads, so narrow
  screens (where the rail is hidden) don't request the rail ad.
- **Homepage:** one, under the featured (newest) post.

AdSense only serves on sites approved in the account, so ads run on
production (`www.jetsfix.com`) and on **`preview.jetsfix.com`**: the same
Worker and content as the preview, under the approved domain, with **test
ads** (`data-adtest="on"`, not counted or paid — don't click real ads on
your own site). `www.jetsfix-preview.com`, Workers Builds previews
(`*.workers.dev`) and localhost can't serve ads; they show a dashed
placeholder where each ad would be. A unit AdSense doesn't fill takes no
space. Config is in `src/utils/ads.ts`.

`preview.jetsfix.com` is noindexed like the other preview; its
`robots.txt` admits only AdSense's crawler (`Mediapartners-Google`, which
doesn't index). Its `/_emdash/admin` redirects to `www.jetsfix-preview.com`,
whose origin the passkeys are bound to.

**In the AdSense dashboard, keep Auto ads off for jetsfix.com** (Ads → By
site). Auto ads put Google-chosen ads anywhere on the page, on top of these
slots. The Ghost site most likely relied on them: its three per-post slots
shared a single `adsbygoogle.push()` in `<head>`, so at most one of them
was ever filled.

Visitors from the EEA, UK and Switzerland need a Google-certified consent
message for personalised ads. AdSense's own (Privacy & messaging → European
regulations) works with no code change.

## Deliberately not carried over (yet)

- **Google Analytics `UA-98650382-1`.** Universal Analytics stopped
  processing data in July 2023, so this tag records nothing. Cloudflare Web
  Analytics (free, cookie-less) can be switched on for the zone instead.

Not migrated: Ghost tags (there were none), subscribers (none), members,
SEO meta (none set). Publish dates, slugs, authors (as bylines), drafts and
scheduled posts are kept; each post also stores its Ghost ID in `ghost_id`.
