# Classifier service API (Real Stuff Pro)

Pro adds one thing to the free product: a second opinion from a classifier, a
model that scores how likely a piece of content is to be AI-made. The
extension does not contain the model. It talks to a service over the small
contract on this page, so the engine behind the service can be a trained
detector, a language model or a mix of both, and can change without a new
release of the extension.

No official service exists yet, and the public build of the extension
(`npm run build`) contains no classifier client at all. Everything on this
page applies to the development build (`npm run build:pro`). `service/` holds
the contract as a plain Node
handler (`handler.mjs`), two engines (`engines.mjs`) and a development server
(`dev-server.mjs`). The browser test runs the extension against that same
handler, so what is written here is what is tested.

## Who calls it, and when

Requests are made by the extension's background worker, never by a page.
Nothing is sent unless all of these hold:

- a licence key is saved in Settings,
- a service address is known (built into the release, or typed in Settings),
- the service has confirmed a Pro plan for that key,
- the "Classifier check for long posts" switch is on.

The address must use https. Plain http is accepted for `localhost` and
`127.0.0.1` only, for development.

## Authentication

Every request carries the licence key:

    Authorization: Bearer <licence key>

No cookies are sent. The service must answer browser preflight requests
(`OPTIONS`) and allow the `authorization` and `content-type` headers from any
origin, because the extension holds no special permission for the service's
address.

## Check a key

    GET <service>/v1/licence

    200  {"plan": "pro", "until": "2027-01-31"}      "until" is optional
    200  {"plan": "free"}                            the key is known but has no active plan
    401 or 403                                       the key is not accepted

The extension asks when the user presses "Save and check" and then twice a
day. Any other answer (an outage, a timeout) leaves the stored plan as it was,
so an outage never takes Pro away from someone who has it.

## Score text

    POST <service>/v1/classify
    Content-Type: application/json

    {
      "v": 1,
      "items": [
        {"id": "3f2a...", "kind": "text", "text": "the words of one post"}
      ]
    }

    200
    {
      "results": [
        {"id": "3f2a...", "ai": 0.97}
      ]
    }

- `ai` is the probability that the text is AI-written: 0 means written by a
  person, 1 means AI.
- `id` is chosen by the caller and only echoed back. The service must not
  trust it for caching: hash the text yourself.
- Leave an item out of `results` when the engine cannot judge it. A missing
  result never hides anything.
- `kind` is always `"text"` today. `"image"` and `"audio"` are reserved, and a
  service should skip kinds it does not know.
- At most 32 items a request. The extension sends at most 16.

Other answers:

| Status | Meaning | What the extension does |
| --- | --- | --- |
| 401, 403 | Key not accepted | Drops to the free plan and stops asking until the key is checked again |
| 402 | Key known, no active plan | Same |
| 429, 5xx, timeout | Busy, over quota or down | Pauses for the `Retry-After` time (5 minutes if absent, an hour at most). Hides nothing meanwhile |

## What the extension sends

- Posts in the feeds of X, Reddit and LinkedIn only (`CLASSIFIER_SITES` in
  `src/shared/pro.ts`). Never mail, documents, private-network pages or
  arbitrary websites. On X, a post you opened on its own page is not sent.
- Only posts that the free checks let through (no label, no keyword, not on a
  list), and only while they are still below the visible part of the page.
- Only the words of the post: no author name, no address of the page, no
  account information.
- Text shorter than 400 characters is not sent. Longer text is cut to 1,200
  characters at a word boundary. Whitespace is collapsed.
- At most 20 posts per page load and 200 new posts a day per browser. The
  service should enforce the plan's real quota and answer 429 beyond it.

The extension remembers scores for 30 days under a hash of the text (up to
4,000 entries), so the same post is not sent twice. It stores no text.

## What the extension does with a score

A post scoring 0.9 or more is hidden and replaced by a bar that says a
classifier rated it as AI-written, with a Show button. Show brings the post
back for good. If the reader has already scrolled to the post by the time the
score arrives, it is left alone. All numbers in this section and the one
above are in `REVIEW` (`src/shared/pro.ts`) and `CLASSIFY_LIMITS`
(`src/background/classify.ts`). They are starting values and have to be set
again, with measurements, once an engine is chosen.

## The development server

    npm run service
    ENGINE=llm LLM_URL=http://localhost:11434/v1 LLM_MODEL=<model> npm run service

It listens on `http://localhost:8787` and accepts the key `dev` (set `PORT`
and `KEYS` to change either). It has no accounts, no billing and no rate
limits, and must not be put on the internet as it is.

- `ENGINE=mock` (the default) is a test double, not a detector. It rates text
  that contains one stock phrase as AI so that tests have something to hide.
- `ENGINE=llm` asks a language model for a probability over the
  chat-completions wire format that many hosted providers and local model
  runners speak. Set `LLM_KEY` for a provider that needs one. How good this is
  depends entirely on the model.

An engine is one function: text in, a score out. Adding a hosted detector or
a model of your own means adding a function to `service/engines.mjs`.

## Measure before trusting

    npm run eval -- --data samples.jsonl --service http://localhost:8787 --key dev

`samples.jsonl` holds one object per line, `{"text": "...", "label": "ai"}` or
`{"text": "...", "label": "human"}`. The script sends the texts through the
same sampling as the extension and prints, for several cut-off scores, how
much AI text is caught and how many human texts would be wrongly hidden. An
engine should not ship until the second number is very small on a few hundred
recent, real posts: hiding a person's own writing as "AI" is the worst mistake
this product can make.

## What a real service still needs

Accounts and payment, issuing and revoking keys, quotas per plan, rate
limiting, abuse protection, logging that does not keep post text longer than
needed, a privacy policy, and a decision on where it runs. See
docs/OPEN_QUESTIONS.md.
