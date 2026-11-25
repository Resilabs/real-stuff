# Third-party data in this build

The code in this repository was written for this project and is licensed under
GPL-3.0-or-later (see LICENSE). The blocklists under `data/generated/` are
compiled from the open lists below by `npm run data`, and each keeps its own
licence. Exact versions are pinned in `data/generated/sources.lock.json`.

## spotify-ai-blocker (Spotify artist ids and names)

Source: https://github.com/CennoxX/spotify-ai-blocker
Licence: MIT

    MIT License

    Copyright (c) 2026 CennoxX

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.

## Soul Over AI (Spotify, Apple Music and YouTube ids of AI music projects)

Data provided by Soul Over AI (https://souloverai.com), from
https://github.com/xoundbyte/soul-over-ai. Licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Modified from the original:
only the ids and names are kept, merged with the list above and de-duplicated.
Artists the source marks as using AI for part of their work are kept apart and
applied only with the "AI-assisted artists" switch.

## uBlockOrigin & uBlacklist Huge AI Blocklist (sites that publish AI-generated images)

Source: https://github.com/laylavish/uBlockOrigin-HUGE-AI-Blocklist
Licence: CC0 1.0 Universal (public domain dedication). No attribution is
required; it is given here anyway. The list's stricter file, which names large
sites that carry AI images among others, is applied only with the "Strict
image filtering" switch.

## AiSList (YouTube channel handles)

Channel list by AiSList (https://github.com/Override92/AiSList), licensed
under CC BY-NC 4.0 (https://creativecommons.org/licenses/by-nc/4.0/). Modified
from the original: only the channel handles are kept, normalised and
de-duplicated. The compiled list lives in its own file,
`data/generated/yt-handles.json`, which carries the licence name.

This licence allows non-commercial use only. `npm run data -- --without
aislist` builds without the list. Whether a build of a product that sells a
Pro plan may include it has to be settled with the list's maintainer before
any public release. See docs/OPEN_QUESTIONS.md.

## Not included

- No third-party cosmetic rule list is bundled. People can add rules of their
  own choosing under "My rules" in settings.
