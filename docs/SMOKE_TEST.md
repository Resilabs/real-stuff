# Live-site smoke test

The automated tests use fixture pages. This checklist is the pass on the real
sites. `npm run build && npm run test:live` does the sites that need no
account: it loads `dist/` into Chrome, opens each page, and prints the
extension's page report plus any AI entry point still on screen. The rows that
need an account are done by hand. A first pass was done on 30 November 2026;
see the end of this file.

Setup for the manual rows: `npm install && npm run build`, open
`chrome://extensions`, enable Developer mode, "Load unpacked", choose `dist/`.
Pin the toolbar icon.

For every row: the listed thing is gone, the badge counts it, and switching
"Filter this site" off in the popup brings it back without a reload.

**When a row fails**, open the popup on that page, press "Copy page report"
and paste the result next to the row. The report lists every rule that applies
on the page with its number of matches, what each module hid and why, and how
long scanning took. A rule with 0 matches on a page where its target is
visible is a stale selector.

## On by default

| Where | Do this | Expect |
| --- | --- | --- |
| Google | Search for a question that normally shows an AI Overview, such as "how do vaccines work" | No AI Overview block. No "AI Mode" tab or button. Organic results untouched. |
| Google | Repeat with `&hl=de`, `&hl=fr`, `&hl=es` added to the address | Same, in each language. |
| Google | Open a "People also ask" entry that answers with an AI Overview | A bar "AI answer hidden." with Show. Show reveals it and it stays revealed. |
| Google | Look beside the "People also ask" heading | A small "Hide AI" switch. Turning it off restores the overview; turning it on hides it again. |
| Google Images | Search "fantasy castle art" | Tiles from AI image sites are gone, with no blank holes in the grid. Tiles from Pinterest and stock sites are still there. |
| Google | Search "chatgpt" | Nothing extra is hidden by keyword. |
| Bing | Any informational query | No generated answer card, no Copilot tab or buttons. Search box still works. |
| DuckDuckGo, Brave, Ecosia, Yahoo | Any informational query | No Search Assist, Leo answer, AI search entry or Scout summary. |
| YouTube home | Scroll | Cards mentioning AI terms are gone, and so are cards from listed AI channels. No "Ask" button under videos. |
| YouTube | Open a video with "Altered or synthetic content" in its description panel | Warning card over the player with Home and Subscriptions. Closing it lets the video play. |
| YouTube | Open an ordinary video while a recommended video in the sidebar carries an AI badge | No warning on the video being watched. |
| YouTube | Open a video tagged #aivideo or similar | A warning, once per video. |
| YouTube Shorts | Scroll past a tagged Short | Warning appears on that Short and goes away on the next one. |
| YouTube | Go from home to a video to a channel page | The badge shows the current page's count each time, not a running total. |
| TikTok | For You feed | A video with TikTok's "AI-generated" label gets a card with Skip. Search and profile grids lose AI-tagged tiles. |
| X | Home timeline | Posts mentioning AI terms gone. No Grok link in the sidebar, no Grok buttons on posts. |
| X | Open a single post that mentions AI | The post itself stays. |
| Instagram | Feed | Posts with the "AI info" label or AI hashtags are gone once they are below the fold. |
| Instagram | Open a labelled post or reel directly | Warning card with Home and Explore. |
| Facebook | Feed | AI-related posts below the fold are gone. A labelled reel shows a warning card. |
| Threads | Feed | AI-related posts gone. |
| Reddit | r/all and a search page | AI-related posts gone, Answers preview gone. A comments page is untouched. |
| Pinterest | Home and a pin labelled "AI modified" | AI-related pins gone. The labelled pin is blurred behind a card with Show. |
| Spotify | Search for an artist from `data/generated/lists.json` | Rows and cards by that artist are gone. Playing one of their tracks skips to the next. |
| YouTube Music, SoundCloud, Apple Music | Same | Same. These match by name, so check that a human artist with a similar name survives. |
| IMDb | A popular title's page | No AI review summary. |
| Hacker News, a blog index, a forum | Browse | List entries that mention AI are replaced by a bar "Hidden: mentions AI." with Show. Article pages are untouched. |
| Wikipedia | Open the article on ChatGPT | Nothing hidden: the page's own subject is AI. |
| chatgpt.com, github.com, a .gov site, `localhost` | Browse | Popup says Real Stuff stands down here. Nothing hidden. |

## Off until switched on (Settings, "More sites")

| Where | Switch | Expect |
| --- | --- | --- |
| LinkedIn | AI-related posts on LinkedIn | AI-related feed posts gone. |
| Amazon product page | AI summaries on Amazon and eBay | No "Customers say" AI summary, no Rufus. |
| eBay listing | Same | No AI-generated highlights block. |
| Gmail | AI in Gmail and Google Docs | No Gemini button, no "Help me write". In the Promotions and Social tabs, mail that mentions AI is gone. Primary is untouched. |
| Google Docs, Slides, Drive | Same | No "Ask Gemini", no generative menu entries or promo cards. |
| Outlook on the web, Word online | Copilot in Outlook and Microsoft 365 | No Copilot buttons or panes, including inside the editor frame. |
| Adobe Acrobat web, Foxit, Xodo, Nitro, iLovePDF | AI assistants in PDF tools | No AI assistant buttons or summary cards. |
| A major news site | AI-related stories on news sites | Without the switch nothing is hidden; with it, AI-related teasers are. |

## How strict, and your own lists

| Where | Do this | Expect |
| --- | --- | --- |
| Any feed | Find posts that mention Claude Monet, a Gemini horoscope or a llama | Visible in Balanced mode, hidden in Strict. "Claude 3.5" is hidden in both. |
| Settings | Add "Claude Monet" under phrases that are never an AI mention, in Strict mode | Posts about the painter stay. |
| Settings | Turn off "Leave a Show bar on other websites" | Hidden entries on a blog index leave no bar. |
| Google Images | Turn on "Strict image filtering" | Tiles from Pinterest, Shutterstock, DeviantArt and ArtStation go as well. |
| Spotify | Turn on "AI-assisted artists" and search for one of the artists under `assisted` in `data/generated/lists.json` | Hidden with the switch, visible without it. |
| Any site | Custom keywords: switch on, add a word | Entries containing the word are gone; searching for the word shows them. |
| YouTube | Custom channel lists | A blocked channel's cards vanish; an allowed channel survives a keyword hit; "Block channel" on a warning card adds to the list. |
| Settings | "Never filter here": add a site, then remove it | Filtering stops on that site, then resumes. The site switch in the popup shows the same state. |
| Settings | "My rules": add `example.com##h1`, then open example.com | The heading is gone, and the page report lists the rule as "[my rule]" with 1 match. |
| Any | Schedule: pick hours that exclude now | Popup shows that it is outside scheduled hours. Flipping the main switch on overrides until the schedule next agrees. |
| System | Switch the operating system between light and dark | Popup and settings follow. |

## Pro (with the development service)

The public build has no Pro, so this part needs the development build: run
`npm run build:pro` and reload the extension. Then run `npm run service` in
the repository. In Settings, under Real Stuff Pro, enter the key `dev` and the
service `http://localhost:8787`, press "Save and check", and switch on
"Classifier check for long posts".

| Where | Do this | Expect |
| --- | --- | --- |
| Settings | A wrong key | "The service did not accept this key." The switch stays locked. |
| Settings | The key `dev` | "Pro is active." The switch unlocks. |
| X, Reddit, LinkedIn | Scroll a feed with long posts | The test double rates nothing as AI unless a post contains the phrase "delve into the rich tapestry", so nothing should be hidden. The page report shows `classifier.asked` rising for long posts only. |
| X | Post or find a long post that contains that phrase, and reach it by scrolling | It is replaced by a bar "Hidden: a classifier rates this as AI-written." with Show. Show brings it back for good. |
| X | Open one long post on its own page | Not sent (`classifier.asked` stays 0). |
| Facebook, Gmail, a blog | Browse with the switch on | `classifier.on` is false in the page report. Nothing is sent. |
| Any | Stop the service, keep browsing | Nothing breaks and nothing is hidden by the classifier. |

## Live pass, 30 November 2026

Run from a cloud network, so some sites answered with a bot check. Those are
listed as not checked; nothing was signed in to and no bot check was answered.
Google was checked in an ordinary browser by running the extension's own
Google code inside the live results page.

| Where | Result |
| --- | --- |
| Google search | Pass. AI Overview, the AI Mode tab and button, the new "Ask anything" box and "New thread" gone; all 7 organic results stay. "Hide AI" switch beside "People also ask". An AI answer opened in "People also ask" became the "AI answer hidden." bar. |
| Google Images | Pass. All 100 tiles expose their source site and grid cell. craiyon.com and stockcake.com tiles are on the default list; DeviantArt, ArtStation, Pinterest and Etsy only in Strict. |
| Bing | Pass. The AI Mode (Copilot Search) tab is gone. |
| DuckDuckGo | Fixed. "Ask Duck.ai" beside the tabs and "Duck.ai" in the menu were showing; two rules added. Results page itself not checked (bot check). |
| YouTube search | Fixed. Shorts in the new grid shelf were never scanned, so Shorts titled "AI Video #aivideo" or tagged #aicat stayed. YouTube's AI "Summary" under each result is hidden. |
| YouTube, listed channel | Pass. Videos by a listed channel ("Bolero Encantado") are hidden from search. Its channel card and its Shorts stay, because search Shorts carry no channel handle. |
| YouTube Shorts page | Pass. "This video is tagged #aivideo." card with Home and Subscriptions. |
| YouTube watch page | Fixed. Hashtags in the title were ignored when the description was empty. Re-check live (YouTube started a bot check partway through). |
| Spotify | Pass, then improved. Listed artists (The Velvet Sundown, Breaking Rust) hidden; "The Velvet Showdown" stays. Rows Spotify itself tags "AI Persona" are now hidden too, listed or not. |
| SoundCloud | Fixed. A 2017 account called "LoFi" was hidden because the list has an artist called "lofi". Names made only of genre words ("lofi", "soul tunes", 26 in all) are no longer matched by name. Listed artists still hidden. |
| A news site (NPR) | Pass. Stands down by default; with the news setting on, 12 AI stories hidden. |
| The Verge | 7 AI stories hidden by default: it is not on the major news list, so it is treated like any other site. |
| Wikipedia, chatgpt.com | Pass. Real Stuff stands down. |
| Not checked | Reddit, X, Hacker News, Brave, Ecosia, Yahoo, IMDb, Amazon, eBay (blocked the cloud network); YouTube Music (refuses headless Chrome); Instagram, Facebook, Threads, TikTok, LinkedIn, Gmail, Microsoft 365, Apple Music (need an account). |
