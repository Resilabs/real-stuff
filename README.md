# Real Stuff

A browser extension that hides AI answers, AI features and AI-made content on
the sites people use every day, so that what is left is the real stuff.

**Status: getting ready for launch, not yet tried on the live sites.** It
builds, passes 278 unit and page tests and a 48-check run in real Chrome
against fixture pages. Before relying on it, read:

- [docs/LAUNCH.md](docs/LAUNCH.md): what is left before the first public release
- [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md): what is decided and what is still open
- [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md): the checklist for the live sites
- [docs/PARITY.md](docs/PARITY.md): how it compares with the extension it started from

## Free and Pro

| | Free | Pro |
| --- | --- | --- |
| Everything in "What it does" below: every site switch, labels, blocklists, keywords, rules, the schedule, your own lists and rules | Yes | Yes |
| Classifier check: long posts that carry no label and mention no keyword are scored by a model, and the ones it rates as AI-written are tucked away behind a Show bar (feeds of X, Reddit and LinkedIn) | No | Yes |

The split follows cost. Everything free runs on your device and costs nothing
to run. A classifier costs money for every post it looks at, so it sits behind
a licence key and a service. The engine behind that service is swappable: a
trained detector, a language model, or a mix of both
([docs/CLASSIFIER_API.md](docs/CLASSIFIER_API.md)).

**There is no official classifier service yet, so the public build has no
Pro at all.** `npm run build` makes the package for the store: no Pro section
in settings and no code that talks to a classifier. `npm run build:pro` makes
the development build with Pro. `npm run service` starts a stand-in service on
your own computer, and `npm run eval` measures an engine against labelled
samples before anyone trusts it.

## What it does

| Group | Sites | What is hidden |
| --- | --- | --- |
| Search | Google, Bing, DuckDuckGo, Brave, Ecosia, Yahoo | AI Overviews, AI Mode, assistant answers, AI answers in "People also ask" (behind a Show bar), image results from known AI image sites |
| Video | YouTube, TikTok | AI-related videos in feeds, videos from listed AI channels, AI summaries and Ask buttons; a warning card on videos that are labelled, tagged or called out as AI |
| Social | X, Instagram, Facebook, Threads, Reddit, Pinterest | AI-related posts, posts with the platform's AI label or AI hashtags, Grok, Reddit Answers |
| Music | Spotify, YouTube Music, SoundCloud, Apple Music | Rows by listed AI artists; their tracks are skipped |
| Everything else | Any site | List entries that mention AI (behind a Show bar), embedded AI chat widgets, IMDb AI review summaries |
| Off until you switch them on | LinkedIn, Gmail, Google Docs and Drive, Microsoft 365, Amazon, eBay, PDF tools, news sites | Copilot, Gemini and other assistants, AI summaries, AI-related promotional mail, AI-related posts and stories |

"AI-related" means a keyword match. It is a topic filter and makes no claim
about who or what wrote the text. Two modes: **Balanced** (the default) skips
names that are also ordinary words, such as Claude, Gemini, Bard and Llama,
unless a version number or a second such name is with them; **Strict** hides
on every mention. Keyword hiding stands down when you search for an AI term
or open a page whose own title is about AI.

Controls:

- **Popup**: a main switch, a switch for the current site and one for the
  current page, the reason when filtering is off, and "Copy page report",
  which puts a plain-text account of what matched on the page on the clipboard.
- **Settings**: one switch per group of sites; how strict (keyword mode, Show
  bars, strict image filtering, AI-assisted artists); your own keywords,
  YouTube channel lists and phrases that are never an AI mention; "Never
  filter here"; "My rules" (your own rules in uBlock Origin cosmetic syntax);
  a weekly schedule; Real Stuff Pro; statistics; the bundled lists and their
  sources.

Everything applies live, without reloading the page. Dark mode follows the
system setting.

## Build and install

Requires Node 22 or newer.

    npm install
    npm run build        # writes dist/: the public build, without Pro
    npm run build:pro    # writes dist/ with Pro, for development
    npm run check        # type check, tests, public build
    npm run test:e2e     # real Chrome against local fixtures (needs openssl and Chrome for Testing; point CHROME_PATH at it)
    npm run test:live    # dist/ in Chrome against the real sites, see docs/SMOKE_TEST.md

The browser runs need Chrome for Testing (`npx @puppeteer/browsers install
chrome@stable`), because current releases of regular Chrome ignore the
command-line flag that loads an unpacked extension.

Then open `chrome://extensions`, turn on Developer mode, choose "Load
unpacked" and pick `dist/`. `npm run zip` makes an archive for a store upload.

The blocklists in `data/generated/` are committed, so a build needs no network.
`npm run data` rebuilds them from the upstream lists named in
`data/sources.json` and pins the versions in `data/generated/sources.lock.json`.
`npm run data -- --without aislist` leaves out the one list that is licensed
for non-commercial use only (see Data sources). After editing
`rules/core.rules`, `npm run rules` rebuilds just the rules, offline.

To try the Pro path:

    npm run build:pro    # the public build has no Pro
    npm run service      # stand-in classifier on http://localhost:8787, licence key "dev"

In Settings, under Real Stuff Pro, enter the key `dev` and the service
`http://localhost:8787`, press "Save and check", then switch the classifier
check on. `ENGINE=llm LLM_URL=... LLM_MODEL=... npm run service` asks a
language model instead of the built-in test double, and
`npm run eval -- --data samples.jsonl` reports how many AI texts an engine
catches and how many human texts it would wrongly hide.

## How it is put together

    src/shared/      settings, feature catalogue, Pro state, host classification, gating, rule syntax, stats (no DOM)
    src/detect/      keyword matcher, hashtag and comment signals
    src/engine/      scanner, hider, page context, cosmetic rule layer, in-page cards and bars (shadow DOM)
    src/sites/       one module per site or family of sites
    src/content/     boot sequence for pages and for embedded frames
    src/background/  service worker: list lookups, stats, badge, classifier client
    src/ui/          popup and settings
    service/         the classifier service contract as a Node handler, engines, a development server
    store/           text for every field of the store listing, screenshots, promo tile
    site/            the website, realstuff.online: landing page, guides, FAQ, privacy policy
    rules/core.rules own cosmetic rules, in a subset of uBlock Origin syntax
    data/            upstream source list and the compiled blocklists
    scripts/         list importer, icon drawing, classifier evaluation
    tests/           unit, jsdom and browser tests

Three layers do the work on a page:

1. **Rules.** `rules/core.rules` is compiled at build time. The worker hands
   each page only the rules for its host; plain ones become a stylesheet,
   the rest (`:has-text`, `:upward`, attribute removal) run as scripts. Your
   own rules from Settings join them.
2. **Site modules.** Code for what selectors cannot express: reading labels,
   judging text, asking the worker whether a channel, artist or image host is
   listed, showing warning cards and Show bars, skipping tracks.
3. **Second opinion (Pro).** Long posts that the first two layers let through
   are sent, through the worker, to the classifier service. Only posts the
   reader has not reached yet are asked about, and a hidden post always keeps
   a Show bar, because a classifier can be wrong about a person's own writing.

A source file with a `.public.ts` twin next to it is replaced by that twin in
the public build. That is how Pro is left out: `src/shared/edition.ts`,
`src/background/classify.ts` and `src/ui/pro-section.ts` each have one.

Design choices worth knowing:

- Hiding sets a `data-rs-hidden` attribute that one stylesheet rule targets.
  Nothing is removed, so switching off restores the page exactly.
- Blocklists live in the service worker and are queried in batches. Pages do
  not carry them.
- The worker is the only writer of statistics and badge counts. Statistics
  are counts only: no page address or host name is kept.
- Permissions are `storage` and `alarms`, nothing else.
- Filtering stands down by itself on AI tools, work apps, streaming services,
  government sites and anything on a private network.

## Privacy

In the public build nothing leaves the browser. There is no analytics, no
account and no remote configuration, and the package makes no network requests
of its own. The policy that ships with the listing is in `site/privacy.html`.

A build with Pro changes that in one, narrow way. With a licence key saved, the key is
sent to the classifier service to confirm the plan. With the plan confirmed
and the classifier check switched on, the text of long posts (400 characters
or more, cut at 1,200) in the feeds of X, Reddit and LinkedIn is sent to the
service for scoring, together with the key. Nothing else is sent: no page
addresses, no names, no history, and nothing from mail, documents or any other
site. The extension itself keeps only a hash and a score per post. A published
build has to say all of this in its privacy policy and store listing.

## Data sources

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). In short: Spotify
artists from spotify-ai-blocker (MIT), AI music projects from Soul Over AI
(CC BY 4.0), AI image sites from the Huge AI Blocklist (CC0), and YouTube
channels from AiSList (CC BY-NC 4.0).

AiSList allows non-commercial use only. It ships in its own file so that a
build can leave it out, and whether a product that sells a Pro plan may bundle
it is an open question that has to be settled with its maintainer before any
public release (docs/OPEN_QUESTIONS.md).

## Licence

Real Stuff is closed source. All rights reserved by Resilabs; see
[LICENSE](LICENSE). The bundled lists keep their own licences, as set out in
THIRD_PARTY_NOTICES.md, and the website's fonts are under the SIL Open Font
License.
