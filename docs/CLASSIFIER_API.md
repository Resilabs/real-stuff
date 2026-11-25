# Detection service API

Two features can call a service that you run or choose: AI-voice detection for
videos and AI-text detection for long posts. This build ships no such service
and sends nothing until an endpoint is saved in Settings and the matching Pro
feature is switched on.

Requests are made by the extension's background worker, never by the page.

## Text

    POST <text endpoint>
    Content-Type: application/json

    {"text": "up to 600 characters of the post, without its first five words"}

## Audio

    POST <audio endpoint>
    Content-Type: multipart/form-data

    audio=<file>     about 7 seconds; audio/webm (Opus) where the browser can record it, otherwise audio/ogg or audio/mp4

## Reply (both)

    200 OK
    Content-Type: application/json

    {"prediction": "ai", "confidence": 0.97}

`prediction` is `"ai"` or anything else (for example `"human"`). `confidence`
is between 0 and 1. The field names `label` and `score` are accepted as well.
Any other status code or shape is treated as "no verdict".

## What the extension does with the verdict

| Check | Acts when | Result |
| --- | --- | --- |
| Voice | prediction is `ai` and confidence is at least 0.80 | warning card over the video (YouTube, TikTok, Instagram posts) or the feed post is hidden (Instagram feed) |
| Text | prediction is `ai` and confidence is at least 0.94 | post replaced by a bar with a Show button (LinkedIn, Facebook) |

## Sampling and limits

- Voice, YouTube: every second video watched, after 30 seconds of playback.
- Voice, TikTok and Instagram: every third video that is longer than 45 seconds and not muted, 5 seconds after it starts.
- Text: every second post that is at least 800 characters long and still below the visible part of the page. Latin-script text only.
- Per service: at most 40 requests a day and one every 30 seconds. Audio clips over 2 MB and text over 10,000 characters are refused locally.
- Endpoints must use https (http is accepted for localhost).

These numbers follow the reference extension so that behaviour matches. They
live in `src/classify/voice.ts`, `src/classify/text.ts` and
`src/background/classify.ts`.

## Privacy

Audio from the video a person is watching and text from posts in their feed
leave the browser when these features are on. Any published build has to say
so in its privacy policy and store listing. See docs/OPEN_QUESTIONS.md.
