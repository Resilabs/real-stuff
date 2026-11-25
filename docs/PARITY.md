# How Real Stuff compares with the extension it started from

Real Stuff began as a feature-for-feature rebuild of an existing extension
that hides AI content ("the reference" below), with its own code, interface
and openly licensed lists. It has since moved away from it in several places
on purpose. This file records where the two stand.

Status words:

- **Same**: implemented, and follows the reference.
- **Differs**: implemented, but deliberately or necessarily different. The note says how.
- **Missing**: not built.
- **Unverified** applies to every row: nothing here has been run against the
  live sites yet. It was tested on fixture pages in jsdom and in real Chrome.
  Use SMOKE_TEST.md for the live pass.

## Gating

| Behaviour | Status | Notes |
| --- | --- | --- |
| Master on/off | Same | |
| Per-site and per-page switches | Same | Stored as `off:site:<host>` and `off:page:<host><path>`. Changes apply without a reload (the reference reloads the page). The per-site switches are also an editable "Never filter here" list in settings. |
| Stand down on AI products, work tools, streaming, government sites | Differs | Same idea, own list of 417 domains, which covers roughly half of the reference's. Hosts on a private network (localhost, IP addresses, intranet names) are excluded as well. |
| Stand down when the visitor searched for an AI term | Differs | Same URL parameters, plus path-style searches (`/search/<term>`, `/hashtag/<term>`), plus pages whose own title is about AI. |
| News sites skipped unless a switch is on | Same | Own list of 56 news domains. |
| Free and paid split | Differs | The reference sells groups of sites, custom lists, a schedule, dark mode and two upload-based checks. Here everything that runs on the device is free, and Pro is one thing: the classifier check. |
| Schedule per weekday with presets; a manual flip wins until the schedule agrees | Same | Evaluated in each page instead of flipping the saved master switch every minute. |

## Detection signals

| Signal | Status | Notes |
| --- | --- | --- |
| Keyword topic filter | Differs | Same concepts (models, labs, generic AI terms, `.ai`), own term table. Strict mode behaves like the reference, false positives included (Claude Monet, a Gemini horoscope, "bard", "llama"). Balanced mode, the default, counts such names only with a version number or a second such name. Allow-phrases are new. |
| Custom keywords (20 words of 20 characters) | Same | Free here. |
| AI hashtags | Differs | Own list of 56 tags plus the `aicute*` family. |
| Platform AI labels (YouTube, TikTok, Instagram, Facebook, Pinterest, Spotify) | Same | The YouTube badge check ignores badges on other videos' cards. |
| YouTube comment call-outs (3 distinct phrases in the first 25 comments, skipped when the title uses one) | Differs | Same rule, own phrase list. |
| Blocklists: Spotify artists | Differs | Same open upstream as the reference appears to use. 180 artists that the music source marks as using AI for part of their work are hidden only with the "AI-assisted artists" switch. |
| Blocklists: AI image hosts | Differs | Same open upstream for the main list. Its stricter file of about 50 large mixed sites applies only with "Strict image filtering"; the reference lists specific accounts on those sites instead. |
| Blocklists: YouTube channel handles | Differs | 70,895 handles from an open list that covers 82% of the reference's. That list is licensed for non-commercial use (OPEN_QUESTIONS 3). |
| Blocklists: YouTube music channel ids | Differs | 1,104 ids from an open list, with a further 173 behind the AI-assisted switch. The reference's ids come from a source that could not be identified. |
| Classifiers | Differs | The reference uploads a short audio clip (voice) or a sample of post text to its own servers. Here there is one text check, behind an open service contract (CLASSIFIER_API.md), with its own limits and cut-off, a Show bar on everything it hides, and no service yet. There is no voice check. |

## Sites

| Site | Status | Notes |
| --- | --- | --- |
| Google: AI Overview | Differs | Found by its label (19 label strings covering 13 interface languages, several not yet checked against the live site), then resolved to a container. Label matching is stricter: a search result that merely mentions "AI Overview" in its title is kept. |
| Google: AI Mode tab, buttons, threads controls, promos | Same | |
| Google: AI answers in "People also ask" get a bar with Show | Same | The bar sits inside the answer panel, so it folds with the question. |
| Google: switch next to "People also ask" | Same | Flips the per-page setting live instead of reloading. |
| Google, Bing, DuckDuckGo: image results from AI image hosts | Same | On the Google image grid the result shell is hidden with the tile. |
| Bing, DuckDuckGo, Brave, Ecosia, Yahoo: AI answers and assistants | Same | Expressed as rules in `rules/core.rules`. |
| YouTube: feed filtering by keyword, channel handle, channel name, allow list | Same | Short single-word channel names are not matched against the music list. |
| YouTube: warning over the player for hashtags, disclosure, comment call-outs | Differs | Own card design. No voice check. |
| YouTube: AI summaries, Ask buttons, AI Mode chip | Same | |
| TikTok | Differs | Labels and hashtags only; no voice check. |
| X: AI posts, shared Grok chats, Grok buttons | Same | |
| Instagram, Facebook, Threads | Same | Threads also honours the AI label. No text or voice check. |
| Reddit: AI posts, Answers previews | Same | |
| Pinterest: AI pins, labelled pin pages blurred with Show | Same | |
| LinkedIn: keyword filter | Same | A free switch, off by default. The Pro classifier check can run here. |
| Spotify, YouTube Music, SoundCloud, Apple Music: hide rows, skip tracks | Differs | Artists are matched by id where the page exposes one and otherwise by exact name in artist fields. The reference matches names anywhere in a row, token by token. |
| IMDb AI review summaries | Same | |
| Amazon and eBay | Same | A free switch, off by default. |
| Gmail and Google Workspace | Same | A free switch, off by default. The Drive viewer frame observers were not rebuilt. |
| Google Maps "Ask Gemini" | Differs | Governed by the Search switch here. |
| Microsoft 365, including editor frames | Same | A free switch, off by default. The ribbon divider next to a removed Copilot button is left in place. |
| PDF tools: Acrobat, Foxit, Xodo, Nitro, iLovePDF | Same | A free switch, off by default. Small separator clean-ups were not rebuilt. |
| Any other site: generic list scanner, AI chat widgets | Differs | Same limits (100 candidates, groups of 2 or more, half-viewport cap, wrapper promotion, byline rows). A hidden entry leaves a bar with Show unless that is switched off. |

## Extension chrome

| Part | Status | Notes |
| --- | --- | --- |
| Toolbar badge with the page count | Same | Shows the current page's count after in-app navigation, except on Gmail and Maps. |
| Popup: master, site and page switches, counts | Differs | Own design. Explains why filtering is off. "Copy page report" is new. |
| Settings | Differs | Own design. "How strict", "Never filter here" and "My rules" are new. Dark mode follows the system setting. |
| Statistics: today, ISO week, month, all time | Differs | Counts only, with no "time saved" figure. Written by the worker only, which removes lost updates between tabs. |
| Interface languages | Missing | English only. |
| Payments | Differs | A licence key checked by the classifier service. No payment flow exists yet (OPEN_QUESTIONS 2). |
| Referral rewards, upsell prompts, what's-new page, uninstall survey, share page | Missing | Left out on purpose. |

## Deliberate differences in how it is built

- Hosts are matched as domains, not substrings, so `linux.com` is not mistaken for `x.com`.
- Client-side navigations are detected by watching the URL.
- Statistics and badge counts have a single writer (the worker), so parallel tabs cannot overwrite each other.
- Hidden elements are tagged with an attribute and restored exactly when filtering is switched off.
- Blocklists stay in the background worker and are queried on demand. The content script is about 140 KB.
- Permissions: `storage` and `alarms` only.
- The user's own rules apply wherever the extension is switched on, including sites it otherwise leaves alone.
