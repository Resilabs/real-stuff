# Launch checklist

Two launches. The first is the free extension, public on the Chrome Web Store.
The second is Pro, once it has an engine and a service. This file tracks the
first in detail and lists what the second needs.

Tick a box by changing `[ ]` to `[x]`.

## Launch 1: the free extension

### Ready

- [x] Public build without Pro. `npm run build` leaves out the Pro settings
      section and every line of code that talks to a classifier service, and
      the build fails if any slips in. The browser test proves it in real
      Chrome with storage set the way a paying user's would be.
- [x] Statistics count each item once, and keep counts only.
- [x] Lists updated (30 November 2026).
- [x] Store text for every field of the dashboard: `store/LISTING.md`.
- [x] Privacy policy and a small site: `site/`.
- [x] Three screenshots and a promo tile: `store/` (`npm run store:shots`).
- [x] Release workflow: pushing a tag `vX.Y.Z` checks, builds and attaches the
      package to a GitHub release.
- [x] A report form for "not hidden" and "hidden by mistake".

### Needs you

- [ ] **Live-site pass, the rest.** Google, YouTube, Bing, Spotify,
      SoundCloud, a news site and Wikipedia were checked on 30 November
      (results in `docs/SMOKE_TEST.md`). Still to check from your own
      connection or account: run `npm run test:live` on your laptop (Reddit,
      X and Hacker News block cloud networks), then the signed-in rows by
      hand (Instagram, Facebook, Threads, TikTok, LinkedIn, Gmail, Microsoft
      365) and YouTube Music, which refuses headless Chrome.
- [ ] **AiSList.** The YouTube channel list is licensed for non-commercial
      use and a paid plan is coming. Ask its maintainer, or decide to ship
      without the list (`npm run data -- --without aislist`).
- [ ] **Approve the drafts.** `store/LISTING.md`, `site/privacy.html` and
      `site/index.html`. Fill in the contact address and the date in the
      policy.
- [x] **Host the site.** On Vercel, from this repository with the root
      directory set to `site` and no build step. Every push to `main`
      redeploys it.
- [ ] **Domain.** realstuff.online: add it to the Vercel project (apex as the
      main address, www redirecting to it) and set the DNS records Vercel
      shows at the registrar. hideaislopfor.me can redirect to it.
- [ ] **Search Console and Bing Webmaster Tools.** Verify realstuff.online in
      both and submit https://realstuff.online/sitemap.xml. Search Console
      verification is also what lets the store show the site as the official
      address. Bing also powers the web answers in Microsoft Copilot.
- [ ] **Developer account.** Register with an email you will keep (it cannot
      be changed later), pay the one-time fee, set the publisher name and
      confirm a contact email.
- [ ] **Two more screenshots,** taken on live sites with the popup open
      (`store/LISTING.md` says which).
- [ ] **Your calls.** How the README describes authorship; whether to take
      legal advice before going public, since the selectors were learned from
      another extension.
- [ ] **Let Actions open pull requests.** In the organisation's Actions
      settings. The weekly list update pushes a branch and then fails to open
      its pull request without it.

### Then

- [ ] Fix whatever the rest of the live-site pass finds. The 30 November
      fixes have tests built from what the real pages showed.
- [ ] Set the version in `package.json`, update `CHANGELOG.md`, and push the
      tag. The release workflow produces `real-stuff-<version>.zip`.
- [ ] Upload the zip in the dashboard and paste the fields from
      `store/LISTING.md`.
- [ ] Publish to a private list of testers first. Then switch to public.
      Review usually takes days and can take weeks for a new publisher whose
      extension runs on every site.
- [ ] After the listing is live: put its address on the site's "Add to
      Chrome" buttons (one in the home page's hero, one in each guide).

## After launch

- Firefox build.
- Translations and an accessibility pass.
- Moving the term, hashtag and phrase lists out of code into data files.

## Launch 2: Pro

Built in the extension, and kept out of the public build until these are done:

- [ ] Choose the engine, after measuring candidates on labelled posts
      (`npm run eval`).
- [ ] Build and host the service: accounts, payment, keys, quotas, a shared
      cache.
- [ ] Set the price and the daily cap together with the engine's cost.
- [ ] Settle AiSList, if it is not settled already.
- [ ] Update the privacy policy, the store's data-use answers and the listing
      text for what is sent (`store/LISTING.md`, last section).
- [ ] Put the service's address into `BUILT_IN_SERVICE`
      (`src/shared/pro.ts`) and make the store build with Pro.

See `docs/OPEN_QUESTIONS.md` for the reasoning behind each of these.
