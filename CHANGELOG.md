# Changelog

## 1.0.0, 6 December 2026

The first release, submitted to the Chrome Web Store.

- First pass on the live sites (see the end of `docs/SMOKE_TEST.md`), and
  `npm run test:live` to repeat it. Fixed what it found:
  - YouTube: Shorts in search results and shelves are filtered. They sit in a
    new grid layout that was never scanned.
  - YouTube: feed cards tagged #aicat, #aivideogenerator and other AI
    hashtags are hidden even without the word "AI" in them.
  - YouTube: a video with an AI hashtag in its title gets the warning when its
    description is empty.
  - DuckDuckGo: the "Ask Duck.ai" link beside the tabs and the "Duck.ai" menu
    item are hidden.
  - Spotify: rows and cards that Spotify itself tags "AI Persona" are hidden,
    whether or not the artist is on a list.
  - Music services and YouTube: names made only of genre words, such as
    "lofi" or "soul tunes", are no longer matched by name, so people who
    happen to use them are not hidden.
- `npm run rules` rebuilds the rules file after editing `rules/core.rules`
  without downloading the lists again.
- The public build has no Pro. `npm run build` leaves out the Pro section of
  settings and all code that talks to a classifier service, and fails if any
  slips in. `npm run build:pro` keeps them for development.
- Switching filtering off and on no longer counts the same items twice in
  statistics.
- Statistics keep counts only. The unused list of recently filtered sites is
  no longer stored.
- Text in settings and the popup is the intended size. Chrome was shrinking
  everything that had no size of its own.
- Lists updated on 30 November 2026.
- Closed source: the code is now all rights reserved instead of GPL.
- Website, realstuff.online: redesigned as a proof sheet in ink and an editor's
  orange pen, with a live demo that strikes the AI out of Google search,
  Google Images, YouTube and a news site. The demo tours the four pages once,
  pauses on hover and stops at the first click or key press. Guides, an FAQ, structured data, a sitemap and crawler rules for search and
  AI answer engines.
- Store listing text, privacy policy, a small site, store images, a release
  workflow and a launch checklist.

## 0.1.0

First complete draft: free filtering on every supported site, the Pro
classifier path behind a service contract, GPL licence.
