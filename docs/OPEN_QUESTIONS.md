# Decisions and open questions

What has been decided, what was built as a result, and what is still open.
The reasoning behind each proposal is in the shared document "Real Stuff:
proposed answers to the open questions". Item numbers in brackets refer to
the numbering used there and in the first draft of this file.

## Decided

| Decision | Outcome | Where it shows |
| --- | --- | --- |
| Name (2) | Real Stuff | Manifest, popup, settings, cards, package, docs. Internal prefix `rs`. The icon is still the first-draft drawing. |
| Price (7) | Everything that runs on the device is free, with no plan check anywhere. One paid add-on, Pro: detection by a classifier (a trained model, a language model, or a mix). | `src/shared/features.ts`, `src/shared/pro.ts`, README |
| Licence (3) | Closed source: all rights reserved by Resilabs. (First decided as GPL; changed on 30 November 2026.) Lists keep their own licences. | `LICENSE`, `THIRD_PARTY_NOTICES.md` |
| YouTube channel list (6) | Bundle AiSList, credited, in its own file. See open question 3: a paid plan changes the footing of this decision. | `data/generated/yt-handles.json` |
| Keyword filter (12) | Balanced by default, Strict available. Allow-phrases. Stand down on pages whose own title is about AI. Show bars on other websites. | Settings, "How strict" |
| Rule list whose maintainers ask AI agents to stay away (5) | Left out for good. A "My rules" box takes any rules a person chooses to paste. | Settings, "My rules" |
| Exclusions (10) | No attempt to copy another list. Private-network hosts are excluded, and the per-site switches are an editable "Never filter here" list. | `src/shared/hosts.ts`, Settings |
| "Time saved" (17) | Dropped. Statistics show counts only. | Settings, "Statistics" |
| Music list labels (20) | Artists the source marks as using AI for part of their work (180) are hidden only with the "AI-assisted artists" switch, even where another list includes them. | `scripts/import-data.ts` |
| Mixed image sites | The image list's stricter file (about 50 large sites that carry AI images among others) applies only with "Strict image filtering". | `scripts/import-data.ts` |
| Dark mode (22) | Follows the system setting. | `static/ui.css` |
| List updates (19) | A weekly job rebuilds the lists and opens a pull request when one changed. Nothing is fetched at run time. | `.github/workflows/update-lists.yml` |
| Public build | The package for the store has no Pro: no settings section and no classifier code. Pro stays in the development build until it has an engine and a service. | `build.mjs`, the `.public.ts` files |
| Statistics | Counts only, by day, group of sites and type. Each item counts once, also when filtering is switched off and on. | `src/shared/stats.ts`, `src/engine/hider.ts` |
| Diagnostics (9, 21) | "Copy page report" in the popup: every rule that applies with its match count, what each module hid and why, scan counts and timings, classifier counts. | `src/content/boot.ts` |

Also fixed after a re-read of the first draft: pages no longer re-read their
state whenever statistics are saved; the badge shows the current page's count
after in-app navigation (except Gmail and Maps); the YouTube "AI" badge check
ignores badges on other videos' cards; upstream regular expressions are
checked at import time; the boot sequence has a page-level test; tests run on
every push.

## Open: Real Stuff Pro

Pro is built as far as the extension goes: licence key, plan check, the
classifier client with limits and a cache, the check on long posts with Show
bars, a written service contract, a development server and an evaluation
script (docs/CLASSIFIER_API.md). It is left out of the public build
(`npm run build`) and present in the development build (`npm run build:pro`).
What is open is everything behind the contract. docs/LAUNCH.md lists the
steps in order.

### 1. Which engine

The contract takes any engine. The candidates:

- A trained AI-text detector, bought as an API. No model to maintain; priced
  per word, which adds up quickly on feeds (question 4).
- A language model asked for a probability. `ENGINE=llm` in the development
  server does this today, so it can be tried at once. Cheap per post with a
  small model; how well a general model tells AI text from a person's writing
  has to be measured, not assumed.
- A model of our own, trained on labelled posts. No cost per call beyond
  hosting, and it could even run in the browser; needs data, training and
  upkeep as generators change.
- A mix: a cheap first pass, with the expensive engine only for uncertain
  posts.

Whatever is picked gets measured first with `npm run eval` on a few hundred
recent, real posts (half written by people, half AI). Suggested bar: fewer
than 1 human post in 100 wrongly hidden at the cut-off the extension uses.
Needed from you: the choice, or a go-ahead to compare two or three and report.

### 2. Who runs the service, and how people pay

A real service needs accounts, payment, key issuing and revoking, quotas per
plan, rate limiting and a place to run. The licence key design assumes the
service itself knows who has paid, because it is the service that carries the
engine bill; a check inside the extension alone could be removed by anyone,
the more so with the code open. Open: hosting, payment provider, price, and
the address that goes into `BUILT_IN_SERVICE` (`src/shared/pro.ts`).

### 3. A paid plan and the non-commercial channel list

AiSList, the bundled YouTube channel list, is licensed CC BY-NC 4.0:
non-commercial use only. It was bundled on the footing that the extension was
free. With a Pro plan sold in the same product that footing is gone, even
though the list itself is used only by the free part. Options: ask the
maintainer for permission (reachable through the project's Discord); ship
public builds without it (`npm run data -- --without aislist`, which leaves
YouTube filtering to keywords, labels, hashtags and channel names); or offer
the list as a separate, free download. Until this is settled the repository
stays private. This is a licence question, so treat this note as a starting
position and not as legal advice.

### 4. Cost per user

Cost is posts sent times the engine's price. The extension caps a browser at
200 new posts a day and 20 per page, sends at most 1,200 characters per post,
and never sends the same text twice. The service adds a shared cache, so a
post seen by many people is scored once. With an engine priced per word the
cap would still cost dollars a day for a heavy user; with a small language
model or a model of our own, far less. The caps, the price of the plan and
the engine have to be set together.

### 5. Which sites, and whose words

Posts are sent from the feeds of X, Reddit and LinkedIn only. Facebook and
Instagram are left out on purpose: much of what appears in those feeds was
shared with friends only, and sending it to a service is a different matter
from sending public posts. Threads, YouTube comments and other websites are
candidates. A store listing and a privacy policy have to describe exactly
what is sent before Pro can ship.

### 6. Numbers that are placeholders

The cut-off (0.9), the length limits (400 to 1,200 characters), the caps and
the 30-day cache are starting values of our own. Posts that are already on
screen when the page loads are not checked, so that nothing vanishes while it
is being read; that leaves the first screenful unchecked. All of it is to be
tuned with the chosen engine.

### 7. Other kinds of content

Only text is checked. The contract reserves `image` and `audio`. The first
draft (commit `e54ebf6`) had a sampler that recorded a few seconds of a
video's sound for an AI-voice check; it was removed with the old plan model
and can be rebuilt on the new contract if voice detection is wanted.

## Open: everything else

### 8. Nothing has been verified on the live sites (9)

Every site module is tested against fixture pages only. Selectors may already
be stale. docs/SMOKE_TEST.md is the checklist: about an hour with the built
extension, pasting the page reports back. Most fragile: Google (obfuscated
class and `jsname` values), Facebook post detection, the Gmail category panel
ids, Instagram labels in other languages, the Spotify and YouTube Music
player markup used for skipping, and the Reddit post body used by the Pro
check.

### 9. Before the repository goes public (4)

This project was written after a full read of an existing extension. No code,
interface text, icons or bundled lists were copied, but the selectors for AI
features on each site were learned from it. Done so far: its tuning numbers
are gone (the detectors and the time estimate were removed, and Pro uses its
own values), and the docs no longer name it. Still to do: re-derive each
selector on the live sites and note the date and page beside it (part of 8);
read that extension's terms of use (opening its website needed an approval
that did not come through); decide whether to take legal advice, which
matters more now that there is a paid plan.

### 10. How the README describes authorship (5)

The proposal to add a line saying an AI assistant wrote the code was marked
"Change". Nothing was added. Needed from you: the wording you want, or
confirmation that the README should say nothing.

### 11. Firefox (18)

Not built. Firefox needs both `scripts` and `service_worker` under
`background`, a Gecko id, and a run of the test suite there.

### 12. Translations and accessibility (15, 22)

All strings are in English and live in the TypeScript files. Moving them into
`_locales`, adding languages, a screen reader pass and a contrast check are
one piece of work, not started. A what's-new note in settings is also not built.

### 13. Signal lists in code (14)

The term, hashtag and comment-phrase lists are still in TypeScript. Moving
them into data files would let them be reviewed without touching logic.

### 14. Upstream lists (11, 20)

- Soul Over AI is marked deprecated in favour of a successor project. Its
  licence and format have not been checked (opening that repository needed an
  approval that did not come through).
- Most music entries are suspected, not confirmed, and names are matched
  exactly, so a human artist who shares a name with a listed project is
  hidden too. On YouTube, short single-word channel names are no longer
  matched against the music list.
- The YouTube music channel list (1,104 ids, plus 173 behind the AI-assisted
  switch) is smaller than it could be.

### 15. Google details and simplified behaviours (13, 16)

To settle in the live pass: label strings in other interface languages, the
"still generating" state, stray separators left next to removed buttons in
Microsoft 365 and the PDF tools, and the Drive viewer frames.

### 16. Smaller things

- The page report gives scan time per page, not per module.
- Refreshing lists at run time from our own releases would be a sound second
  step for plain lists of ids and hosts; rule lists with scripted operators
  should stay bundled.
- Safari needs the Xcode wrapper and has not been looked at.
