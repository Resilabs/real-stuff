# Open questions

Everything that could not be settled while building the first draft, kept in
one place for the brainstorm. Each item says what is known, what was done for
now, and the options as I see them. Items are grouped by how much they block.

## A. Decisions that are yours to make

### 1. The GitHub repository

The session that built this draft could push only to repositories that already
exist; creating one returned `403` from the GitHub API. If you are reading
this on GitHub, that has been sorted out. The repository should stay private
until items 3 to 5 are decided.

### 2. Name and branding

"AI Filter", the `aif` prefix in the code and the icon (a struck-through
sparkle) are placeholders. The name appears in `static/_locales/en/messages.json`,
`static/manifest.json` (`short_name`), the two HTML pages and
`src/engine/overlay.ts` (`BRAND`). The icon is drawn by `scripts/make-icons.ts`.

### 3. Licence for this repository

None chosen, so the default applies: all rights reserved, repository private.
The bundled lists keep their own licences whatever is chosen here
(THIRD_PARTY_NOTICES.md). One of them (CC BY 4.0) requires the attribution
that is already in place.

### 4. This is a functional clone, written after reading the original's code

The reference extension ships unminified, and this project was written after a
full read of it. No code, interface text, icons or bundled lists were copied;
the engine, the term tables, the exclusion list and the user interface were
written fresh. But it is not a clean-room build: the selectors that locate AI
features on each site, the thresholds and the sampling rules were learned from
the reference so that behaviour matches. Before publishing or charging for it:

- have someone qualified look at copyright and unfair-competition exposure, and
- read the Chrome Web Store rules on copycat and repetitive listings.

Options: keep it private for personal use; publish under a clearly different
identity and feature emphasis; or treat this draft as a specification and
re-derive the site selectors from the live sites (SMOKE_TEST.md would be the
starting point).

### 5. A community rule list whose maintainers ask AI agents to stay away

The plan was to bundle "Stevo's AI Blocklist"
(https://github.com/Stevoisiak/Stevos-AI-Blocklist, MIT), a uBlock-format list
of about 2,300 cosmetic rules for AI features on some 860 sites. It had been
imported and was working when I found a `NO_AGENTS.md` file in that repository
in which the maintainers explicitly ask AI agents not to read, analyze or
reuse its contents.

What was done: the list and everything compiled from it were removed from the
build, the working copy was deleted, the importer no longer references that
repository, and none of its selectors are used in `rules/core.rules` or in the
site modules. Google coverage, which had leaned on it, was rebuilt from the
reference's own markers and label matching.

What it costs: nothing on the sites the reference covers. The optional
"extra rules on other sites" switch has no data now and is hidden in Settings.

Options: (a) leave it out, as now; (b) you add a rule list yourself with
`npm run data -- --rules <file>`, which the MIT licence allows, knowing how
its maintainers feel about AI-built software; (c) ask the maintainers. The
same question applies in spirit to the other community lists: they are made
by people who dislike generative AI, and this extension was written with an
AI coding agent. Their licences permit the use; whether to say so openly in
the listing is a judgment call.

### 6. YouTube channel blocklist

The reference ships 37,467 channel handles. Their origin, by overlap:

| Open list | Licence | Share of the reference's handles |
| --- | --- | --- |
| AiSList | CC BY-NC 4.0 (non-commercial) | 82% |
| echosintherain/aiblockyoutube | none stated | 23% |
| Both together | | 90% |

About 10% have no source I could find. The default build therefore ships
**no** handle list, which is the largest functional gap in the draft:
YouTube filtering works by keyword, channel name, platform label, hashtag and
comments, but not by channel handle. `npm run data -- --with aislist` adds
AiSList for a personal or non-commercial build.

Options: keep it empty; ship AiSList in a free, non-commercial edition; ask
its maintainer for a commercial licence; start an own list (the "Block
channel" button already collects one per user).

### 7. Pro without a payment system

The reference sells Pro through Stripe behind a Cloudflare Worker and stores a
plain `isPro` flag on the client. Here the plan is a switch in Settings.
Options: make everything free; add licence keys checked by a small service;
use a store payment provider. Client-side flags can always be flipped by the
user, in the reference as well.

### 8. The two remote classifiers

The reference uploads a 7 second audio clip (voice) or up to 600 characters of
post text to its own servers and acts on the verdict. The models behind those
endpoints are not public. This build has the clients, the sampling rules, the
thresholds and the limits (CLASSIFIER_API.md) but no service, and it does not
talk to the reference's servers.

Options: run open models behind the documented API (accuracy would have to be
measured first; AI-text detectors in particular have a documented record of
false positives); use a commercial detection API; or drop both features.
Whatever is chosen, uploads of what a person watches and reads must be
disclosed in the privacy policy and the store listing.

## B. Parity gaps

### 9. Nothing has been verified on the live sites

The sandbox this was built in cannot reach the sites, so every site module was
tested against fixture pages only (191 unit and DOM tests, 31 checks in real
Chrome). Selectors come from the reference as of version 1.2.0 and may already
be stale. SMOKE_TEST.md is the checklist for a live pass. Most fragile:
Google (obfuscated class and `jsname` values), Facebook post detection, the
Gmail category panel ids (`:1q`, `:1r`), Instagram labels in other languages,
and the Spotify and YouTube Music player markup used for skipping.

### 10. The exclusion list is a different list

Filtering stands down on AI products, developer and work tools, streaming
services, travel booking and government sites. The reference lists about 590
domains across its site lists; the list here was compiled independently (417
domains) and covers roughly half of those. So the generic scanner will run on
some sites where the reference stays quiet, and the reverse.

Options: grow the list; add a user-editable exclusion list (today there is
only the per-site switch in the popup); or turn the generic scanner into an
opt-in per site.

### 11. YouTube music channel ids

The reference has 473 channel ids from a source I could not identify; only
2.5% appear in the open list used here (1,277 ids from Soul Over AI).

### 12. The keyword filter is a blunt instrument

It hides anything that mentions an AI term, which is the reference's behaviour
and also its main weakness: news about AI, a job post that asks for "AI
skills", Claude Monet, a Gemini horoscope, the Bard of Avon and a llama all
qualify. Channel and artist names are matched exactly against the music
lists, so a human artist who shares a name with a listed AI project is hidden
too. Options: an allow-list of phrases, requiring two signals on generic
sites, or showing a placeholder instead of removing.

### 13. Google details

- Label matching is stricter than the reference (see PARITY.md).
- The "still generating" state is recognised only inside a container Google
  marks as an overview; the reference matches loading words anywhere.
- Label strings for languages other than English are a best effort.

### 14. Own signal lists

Hashtags (56 here, 33 in the reference) and comment phrases (14 and 12) were
written fresh and are not identical sets.

### 15. Parts of the reference that were left out

Referral rewards, milestone upsell prompts, the what's-new page, the uninstall
survey, the share page, exemptions for the reference's own brand and promo
accounts, and 14 of its 15 interface languages. Say which of these you want.

### 16. Small behaviours that were simplified

Listed per site in PARITY.md: separator clean-up in Microsoft 365 and the PDF
tools, the Drive viewer iframe observers, image grid shell pruning, name
matching on music services, the Spotify track-id cross-check, and which
switch governs Google Maps.

### 17. "Time saved"

Statistics credit 10 minutes per hidden item, as the reference does. Hiding a
search answer or a tweet does not save ten minutes. Options: drop the figure,
or use per-type estimates.

## C. Product and engineering questions

### 18. Other browsers

The manifest targets Chrome and Edge (Manifest V3, service worker). Firefox
needs `browser_specific_settings` and a background script entry; Safari needs
the Xcode wrapper. The code sticks to WebExtension APIs that Firefox also
offers and has fallbacks where it does not (`mozCaptureStream`,
`location.ancestorOrigins`), but it has not been run there.

### 19. List updates

Lists are compiled into the build, as in the reference. A scheduled job could
rebuild and publish updates; fetching lists at run time would need a privacy
and store-policy review.

### 20. Upstream health

Soul Over AI is marked deprecated in favour of a successor project and
includes artists that are only partly AI-assisted. The image host list
includes large stock sites that carry AI images among others (results from
them are hidden entirely, as in the reference).

### 21. Performance on heavy pages

Not profiled on live sites. The Google label scan walks every `span` on each
scan (debounced to at most one pass per 120 ms), which follows the reference.

### 22. Accessibility and translations of the new interface

The popup and settings use native controls, `role="switch"` and visible focus
rings, but have not been through a screen reader pass. All strings are in
English and live in the TypeScript files, not in `_locales`.
