# AI Filter (working name)

A browser extension that hides AI answers, AI features and AI-made content on
the sites people use every day. It is a first-draft, feature-for-feature
rebuild of what the "AI Content Shield" extension (version 1.2.0) does, with
its own code, its own interface and openly licensed blocklists.

**Status: first draft.** It builds, passes 191 unit and DOM tests and a
31-check run in real Chrome against fixture pages. It has **not** been run
against the live sites yet. Read these three files before relying on it:

- [docs/PARITY.md](docs/PARITY.md): what matches the reference, what differs, what is missing
- [docs/OPEN_QUESTIONS.md](docs/OPEN_QUESTIONS.md): everything left for discussion, including legal and licensing points
- [docs/SMOKE_TEST.md](docs/SMOKE_TEST.md): the manual checklist for the live sites

## What it does

| Group | Sites | What is hidden |
| --- | --- | --- |
| Search | Google, Bing, DuckDuckGo, Brave, Ecosia, Yahoo | AI Overviews, AI Mode, assistant answers, AI answers in "People also ask" (behind a Show bar), image results from known AI image sites |
| Video | YouTube, TikTok | AI-related videos in feeds, AI summaries and Ask buttons; a warning card on videos that are labelled, tagged or called out as AI |
| Social | X, Instagram, Facebook, Threads, Reddit, Pinterest | AI-related posts, posts with the platform's AI label or AI hashtags, Grok, Reddit Answers |
| Music | Spotify, YouTube Music, SoundCloud, Apple Music | Rows by listed AI artists; their tracks are skipped |
| Everything else | Any site | List entries that mention AI, embedded AI chat widgets, IMDb AI review summaries |
| Pro | LinkedIn, Gmail, Google Docs and Drive, Microsoft 365, Amazon, eBay, PDF tools, news sites | Copilot, Gemini and other assistants, AI summaries, AI-related promotional mail, AI-related stories |
| Pro | Any | Custom keywords, YouTube block and allow lists, a weekly schedule, dark mode, optional AI-voice and AI-text checks through a service you configure |

"AI-related" means a keyword match. It is a topic filter and makes no claim
about who or what wrote the text.

The popup has a main switch, a switch for the current site and one for the
current page, and says why filtering is off when it is. Everything applies
live, without reloading the page.

## Build and install

Requires Node 22 or newer.

    npm install
    npm run build        # writes dist/
    npm run check        # type check, tests, build
    npm run test:e2e     # real Chrome against local fixtures (needs openssl and Chrome; set CHROME_PATH if it is not /usr/bin/google-chrome)

Then open `chrome://extensions`, turn on Developer mode, choose "Load
unpacked" and pick `dist/`. `npm run zip` makes an archive for a store upload.

The blocklists in `data/generated/` are committed, so a build needs no network.
`npm run data` rebuilds them from the upstream lists named in
`data/sources.json` and pins the versions in `data/generated/sources.lock.json`.

## How it is put together

    src/shared/      settings, feature catalogue, host classification, gating, rule syntax, stats (no DOM)
    src/detect/      keyword matcher, hashtag and comment signals
    src/engine/      scanner, hider, page context, cosmetic rule layer, in-page cards (shadow DOM)
    src/sites/       one module per site or family of sites
    src/classify/    samplers for the optional voice and text checks
    src/content/     boot sequence for pages and for embedded frames
    src/background/  service worker: list lookups, stats, badge, classifier client
    src/ui/          popup and settings
    rules/core.rules own cosmetic rules, in a subset of uBlock Origin syntax
    data/            upstream source list and the compiled blocklists
    tests/           unit, jsdom and browser tests

Two layers do the work on a page:

1. **Rules.** `rules/core.rules` is compiled at build time. The worker hands
   each page only the rules for its host; plain ones become a stylesheet,
   the rest (`:has-text`, `:upward`, attribute removal) run as scripts.
2. **Site modules.** Code for what selectors cannot express: reading labels,
   judging text, asking the worker whether a channel, artist or image host is
   listed, showing warning cards and placeholders, skipping tracks.

Design choices worth knowing:

- Hiding sets a `data-aif-hidden` attribute that one stylesheet rule targets.
  Nothing is removed, so switching off restores the page exactly.
- Blocklists live in the service worker and are queried in batches. Pages do
  not carry them.
- The worker is the only writer of statistics and badge counts.
- Permissions are `storage` and `alarms`. Host access for a detection service
  is requested only when you save its address.

## Privacy

Nothing leaves the browser by default. There is no analytics, no account and
no remote configuration. The only network calls the extension can make are to
detection endpoints that you enter yourself
([docs/CLASSIFIER_API.md](docs/CLASSIFIER_API.md)); with those set and the
matching Pro feature on, short audio clips or post text are sent to that
address.

## Data sources

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). In short: Spotify
artists from spotify-ai-blocker (MIT), AI music projects from Soul Over AI
(CC BY 4.0), AI image sites from the Huge AI Blocklist (CC0).

## Licence

Not decided yet (docs/OPEN_QUESTIONS.md, item 3).
