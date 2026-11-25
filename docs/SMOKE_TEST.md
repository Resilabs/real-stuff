# Live-site smoke test

The automated tests use fixture pages. This checklist is the manual pass on
the real sites, which has not been done yet (OPEN_QUESTIONS 9).

Setup: `npm install && npm run build`, open `chrome://extensions`, enable
Developer mode, "Load unpacked", choose `dist/`. Pin the toolbar icon. For the
Pro rows, open Settings and switch the plan to Pro, then turn on the feature.

For every row: the listed thing is gone, the badge counts it, and switching
"Filter this site" off in the popup brings it back without a reload.

## Free

| Where | Do this | Expect |
| --- | --- | --- |
| Google | Search for a question that normally shows an AI Overview, such as "how do vaccines work" | No AI Overview block. No "AI Mode" tab or button. Organic results untouched. |
| Google | Open a "People also ask" entry that answers with an AI Overview | A bar "AI answer hidden." with Show. Show reveals it and it stays revealed. |
| Google | Look beside the "People also ask" heading | A small "Hide AI" switch. Turning it off restores the overview on every Google results page; turning it on hides it again. |
| Google Images | Search "fantasy castle art" | Tiles from AI image sites are gone, with no blank holes in the grid. |
| Google | Search "chatgpt" | Nothing extra is hidden by keyword (search-intent bypass). |
| Bing | Any informational query | No generated answer card, no Copilot tab or buttons. Search box still works. |
| DuckDuckGo, Brave, Ecosia, Yahoo | Any informational query | No Search Assist, Leo answer, AI search entry or Scout summary. |
| YouTube home | Scroll | Cards mentioning AI terms are gone. No "Ask" button under videos. |
| YouTube | Open a video with "Altered or synthetic content" in its description panel | Warning card over the player with Home and Subscriptions. Closing it lets the video play. |
| YouTube | Open a video tagged #aivideo or similar | Same warning, once per video. |
| YouTube Shorts | Scroll past a tagged Short | Warning appears on that Short and goes away on the next one. |
| YouTube | History page | Nothing hidden. |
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
| Hacker News, a blog index, a forum | Browse | List entries that mention AI are gone together with their byline rows. Article pages are untouched. |
| chatgpt.com, github.com, a .gov site | Browse | Popup says the site is on the exclusion list. Nothing hidden. |

## Pro

| Where | Feature to switch on | Expect |
| --- | --- | --- |
| Amazon product page | AI summaries on Amazon and eBay | No "Customers say" AI summary, no Rufus. |
| eBay listing | Same | No AI-generated highlights block. |
| Gmail | AI in Gmail and Google Docs | No Gemini button, no "Help me write". In the Promotions and Social tabs, mail that mentions AI is gone. Primary is untouched. |
| Google Docs, Slides, Drive | Same | No "Ask Gemini", no generative menu entries or promo cards. |
| Outlook on the web, Word online | Copilot in Outlook and Microsoft 365 | No Copilot buttons or panes, including inside the editor frame. |
| Adobe Acrobat web, Foxit, Xodo, Nitro, iLovePDF | AI assistants in PDF tools | No AI assistant buttons or summary cards. |
| A major news site | AI-related stories on news sites | Without the switch nothing is hidden; with it, AI-related teasers are. |
| LinkedIn | AI-written posts on LinkedIn and Facebook | AI-related feed posts gone. |
| Any site | Custom keywords: add a word | Entries containing the word are gone; searching for the word shows them. |
| YouTube | Custom channel lists | A blocked channel's cards vanish; an allowed channel survives a keyword hit; "Block channel" on a warning card adds to the list. |
| Any | Schedule: pick hours that exclude now | Popup shows "Outside your scheduled hours". Flipping the main switch on overrides until the schedule next agrees. |
| Settings | Dark mode | Popup and settings turn dark. |

## Detection services (only with your own endpoint)

Follow CLASSIFIER_API.md with a stub service that always answers
`{"prediction":"ai","confidence":0.99}`:

- YouTube: after 30 seconds of the first video, a warning card appears.
- LinkedIn or Facebook: the second long post below the fold is replaced by a bar with Show.
- The 41st request in a day and any request within 30 seconds of the last are not sent.
