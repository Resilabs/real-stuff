# Parity with the reference extension

Reference: "AI Content Shield" version 1.2.0 (Chrome Web Store id
`eoghcliblbhjimkgnfemelcpfdnmiceo`), as unpacked on 2026-11-24.

Status words used below:

- **Same**: the behaviour is implemented and follows the reference.
- **Differs**: implemented, but deliberately or necessarily different. The note says how.
- **Missing**: not built. Each one is listed in OPEN_QUESTIONS.md.
- **Unverified** applies to every row: nothing here has been run against the
  live sites yet. It was tested on fixture pages in jsdom and in real Chrome
  (see README). Use SMOKE_TEST.md for the live pass.

## Gating

| Behaviour | Status | Notes |
| --- | --- | --- |
| Master on/off | Same | |
| Per-site and per-page switches, available on every plan | Same | Stored as `off:site:<host>` and `off:page:<host><path>`. Changes apply without a reload (the reference reloads the page). |
| Stand down on AI products, work tools, streaming, government sites | Differs | Same idea, own list of 417 domains. The reference's site lists hold about 590 domains (exclusions, streaming, news and Pro sites together); roughly half of them are covered here. See OPEN_QUESTIONS 10. |
| Stand down when the visitor searched for an AI term | Same | Same URL parameters, plus path-style searches (`/search/<term>`, `/hashtag/<term>`). |
| News sites skipped unless a Pro switch is on | Same | Own list of 56 news domains (reference: 30). |
| Free and Pro split | Same | Same split. The plan is a local setting; there is no billing. |
| Schedule per weekday with presets, manual flip wins until the schedule agrees | Same | Evaluated in each page instead of flipping the saved master switch every minute. |

## Detection signals

| Signal | Status | Notes |
| --- | --- | --- |
| Keyword topic filter | Differs | Same concepts (models, labs, generic AI terms, `.ai`), own term table. The known false positives are kept on purpose (Claude Monet, Gemini horoscope, "bard", "llama"). `IA` and `KI` match in exact case here; the reference lower-cases text first in most modules, so they rarely fire there. |
| Custom keywords (Pro, 20 words of 20 characters) | Same | |
| AI hashtags | Differs | Own list of 56 tags plus the `aicute*` family (reference: 33). |
| Platform AI labels (YouTube, TikTok, Instagram, Facebook, Pinterest, Spotify) | Same | |
| YouTube comment call-outs (3 distinct phrases in the first 25 comments, skipped when the title uses one) | Differs | Same rule, own phrase list (14 against 12). |
| Blocklists: Spotify artists | Same | Same open upstream as the reference appears to use (99.9% of its ids are in it). |
| Blocklists: AI image hosts | Same | Same open upstream (92% of its domains, 99.8% of its path entries). |
| Blocklists: YouTube channel handles | Missing by default | The reference ships 37,467 handles. The best open source covers 82% of them but is licensed for non-commercial use only, so the default build ships none. OPEN_QUESTIONS 6. |
| Blocklists: YouTube music channel ids | Differs | 1,277 ids from an open list. The reference's 473 ids come from a source that could not be identified. |
| Remote AI-voice and AI-text classifiers (Pro) | Differs | Clients, sampling rules, thresholds and limits are implemented. The reference's own servers are not used and no service is bundled. OPEN_QUESTIONS 8. |

## Sites

| Site | Status | Notes |
| --- | --- | --- |
| Google: AI Overview | Differs | Found by its label (19 label strings covering 13 interface languages, several of them not yet checked against the live site), then resolved to a container with the same markers the reference uses. Label matching is stricter here: a search result that merely mentions "AI Overview" in its title is kept (the reference hides it). |
| Google: AI Mode tab, buttons, threads controls, ai.google promos | Same | |
| Google: AI answers in "People also ask" get a placeholder with Show | Same | The placeholder sits inside the answer panel, so it folds with the question; there is no separate sync with `aria-expanded`. |
| Google: switch next to "People also ask" | Same | Flips the per-page setting live instead of reloading. |
| Google, Bing, DuckDuckGo: image results from AI image hosts | Same | On the Google image grid the result shell is hidden with the tile; the reference prunes empty shells in a separate step. |
| Bing, DuckDuckGo, Brave, Ecosia, Yahoo: AI answers and assistants | Same | Expressed as rules in `rules/core.rules`. |
| YouTube: feed filtering by keyword, channel handle, channel name, allow list | Same | Handle list empty by default (see above). |
| YouTube: warning over the player for hashtags, disclosure, comment call-outs, voice | Same | Own card design. "Block channel" appears for Pro, not on Shorts. |
| YouTube: AI summaries, Ask buttons, AI Mode chip | Same | |
| TikTok | Same | Video length is read from the video element instead of the progress label. |
| X: AI posts, shared Grok chats, Grok buttons | Same | |
| Instagram, Facebook, Threads | Same | Threads also honours the AI label. |
| Reddit: AI posts, Answers previews | Same | |
| Pinterest: AI pins, labelled pin pages blurred with Show | Same | |
| LinkedIn (Pro): keyword filter and text classifier | Same | |
| Spotify, YouTube Music, SoundCloud, Apple Music: hide rows, skip tracks | Differs | Artists are matched by id where the page exposes one and otherwise by exact name in artist fields. The reference matches names anywhere in a row, token by token. Spotify's "Generative AI" credit triggers a skip without the reference's extra track-id cross-check. |
| IMDb AI review summaries | Same | |
| Amazon and eBay (Pro) | Same | |
| Gmail and Google Workspace (Pro) | Same | The Drive viewer iframe observers were not rebuilt. |
| Google Maps "Ask Gemini" | Differs | Governed by the free Search switch here; by the Pro Workspace switch in the reference. |
| Microsoft 365 (Pro), including editor frames | Same | The ribbon divider next to a removed Copilot button is left in place. |
| PDF tools (Pro): Acrobat, Foxit, Xodo, Nitro, iLovePDF | Same | Small separator clean-ups next to removed buttons were not rebuilt. |
| Any other site: generic list scanner, AI chat widgets | Same | Same limits (100 candidates, groups of 2 or more, half-viewport cap, wrapper promotion, byline rows). |

## Extension chrome

| Part | Status | Notes |
| --- | --- | --- |
| Toolbar badge with the page count | Same | |
| Popup: master, site and page switches, counts | Same | Own design. Explains why filtering is off. |
| Settings: toggles, custom lists, schedule, dark mode | Same | Own design. |
| Statistics: today, ISO week, month, all time, hours saved | Same | Same "10 minutes per item" estimate (OPEN_QUESTIONS 17). Written by the worker only, which removes lost updates between tabs. |
| 15 interface languages | Missing | English only. |
| Payments, licence checks | Missing | OPEN_QUESTIONS 7. |
| Referral rewards, milestone upsell prompts, what's-new page, uninstall survey, share page | Missing | Marketing surface, left out on purpose for the first draft. OPEN_QUESTIONS 15. |
| Exemptions for the reference's own brand, campaign hashtag and promo accounts | Missing | Not applicable to another product. A hook exists (`EXEMPT_PATTERNS`). |

## Deliberate differences from reference bugs

- Hosts are matched as domains, not substrings. The reference routes with `hostname.includes('x.com')`, which is also true for any host that merely ends in those letters, such as `linux.com`.
- Client-side navigations are detected by watching the URL. The reference patches `history.pushState` from the isolated world, which the page's own scripts never see.
- Statistics and badge counts have a single writer (the worker), so parallel tabs cannot overwrite each other.
- Hidden elements are tagged with an attribute and restored exactly when filtering is switched off. The reference rewrites inline styles.
- Blocklists stay in the background worker and are queried on demand. The reference's content script is 1.9 MB because the lists are embedded in it and loaded into every page; the content script here is about 127 KB.
- Permissions: `storage` and `alarms`. The reference also asks for `tabs`, `scripting` and `activeTab`.
