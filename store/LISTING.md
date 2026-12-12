# Chrome Web Store submission

Text for every field of the developer dashboard, ready to paste. It is written
for the public build (`npm run build`), which has no Pro and sends nothing
anywhere. The last section says what has to change before a build with Pro is
submitted.

This is a draft for you to approve. The site is https://realstuff.online, the
privacy policy is https://realstuff.online/privacy, and support and the policy
use tarun@resilabs.com.

## Before you start

- The developer account's email cannot be changed after the account is
  created. Use an address you will keep.
- The account also needs a publisher name and a confirmed contact email.
- The Account tab asks whether you are a trader under EU law (selling or
  acting for a business). Resilabs is a company, so "trader" is the likely
  answer, and a trader's address and phone are shown on the listing to EU
  users. That is a legal call for you to make.
- Upload `real-stuff.zip`, made by `npm run zip`.

## Store listing

**Name** (comes from the package)

    Real Stuff

Keep it as it is. A different extension is already listed as "Hide AI Slop",
so that phrase should not lead the name. Use it in the description instead.

**Summary** (comes from the package, 132 characters at most)

    Hides AI answers, AI features and AI-generated content across search, video, social and music sites.

**Description**

The store rejected the first version (8 December 2026, "Yellow Argon") for
listing too many sites. Its rule: name no more than five sites or brands, and
link to a page for the full list. This version names three, once each, and
keeps "AI" to the few places that need it.

    Real Stuff hides AI slop and keeps the real stuff.

    It removes machine-written answers, built-in assistants and generated content from the sites you use every day, so you see what people made.

    WHAT IT HIDES
    • Search: AI Overviews and AI Mode on Google, the same kind of answers on other major search engines, and image results from known image-generator sites.
    • Video: videos from channels on a community list of synthetic-video channels, automatic summaries and "Ask" buttons on YouTube, and a warning before videos labelled or tagged as synthetic.
    • Social: posts that carry the platform's own label for synthetic content or matching hashtags, and the assistants built into feeds.
    • Music: artists on community lists of machine-made music projects, on Spotify and other streaming services. Their tracks are skipped.
    • Everywhere else: embedded chat assistants, and list entries that mention AI, tucked behind a bar with a Show button.
    • Optional, off until you switch it on: assistants in mail, documents and PDF tools, automatic summaries on shopping sites, and related posts on professional networks and news sites.

    Every supported site is listed at https://www.realstuff.online/#hides

    HOW IT DECIDES
    Real Stuff does not guess who wrote something. It works from signals you can check: labels that platforms add, open community lists of channels, artists and image sites, and a keyword filter for posts that mention AI. Balanced mode skips product names that are also ordinary words, and the filter stands down when you search for the topic yourself.

    YOU ARE IN CONTROL
    • One switch per group of sites, plus a switch for the current site and the current page in the popup.
    • Your own keywords, channels to hide or always show, and phrases that never count as a mention.
    • A list of sites to leave alone, and a box for rules of your own.
    • An optional schedule, so filtering runs only during the hours you choose.
    • Everything applies at once, without reloading, and anything hidden can be shown again.

    PRIVATE BY DESIGN
    Nothing leaves your browser. No account, no analytics, no remote configuration. The lists ship inside the extension and are looked up on your device. It asks for storage, for your settings, and alarms, for the schedule, plus access to the sites you visit so that it can hide content on them.

    OPEN LISTS
    Every list it uses is open, community-maintained and credited in the extension's settings.

    GOOD TO KNOW
    The keyword filter is a topic filter. It hides posts on the topic, including ones written by people, and it cannot spot machine-made content that carries no label and is on no list. Sites change their pages often. If something is not hidden, the popup has a "Copy page report" button for reporting it.

**Category**: Functionality & UI (under "Make Chrome Yours"). If the
dashboard's list has no such entry, Tools (under "Productivity").

**Language**: English.

**Screenshots** (at least 1, up to 5, at 1280 by 800)

`npm run store:shots` writes three from the settings page of the public build
into `store/screenshots/`. Take two more on live sites during the smoke test,
with the popup open, so that people see it working:

1. A Google results page for a question, with no AI Overview and the popup
   showing the count.
2. A feed or list page with a "Hidden: mentions AI." bar and its Show button.

**Small promo tile** (440 by 280, optional): `store/promo-small-440x280.png`.
Listings without one are shown after those that have one.

**Official URL**: https://realstuff.online. The dashboard only offers a site
that is verified in Google Search Console under the developer account's
Google account, so verify it there first.

**Support**: tarun@resilabs.com. Until the repository is public, do not point
support at GitHub issues.

## Privacy practices

**Single purpose**

    Real Stuff hides AI-generated content and AI features on the websites you visit: AI answers in search results, AI assistants built into sites, and posts, videos, images and music that are labelled, listed or described as AI-made.

**Permission justification: storage**

    Saves the user's settings, their own keyword, channel and site lists, their own rules and on-device statistics (counts only). Nothing is stored anywhere but in the browser's extension storage.

**Permission justification: alarms**

    Checks once a minute whether the user's optional schedule (the hours during which filtering is on) has started or ended.

**Host permission justification** (the content script runs on all sites)

    The extension's single purpose is to hide AI content wherever it appears. AI features and AI-made content are spread across search engines, video, social, music, shopping and mail sites and ordinary websites, and embedded AI chat widgets can appear on any site, so the content script has to run on every page to find and hide them. It reads the page only to decide what to hide. It sends nothing off the device and makes no network requests.

**Remote code**

    No, I am not using remote code.

All code is in the package. The bundled lists are data files (JSON), not code.
The package is not minified, to make review easier.

**Data usage**

Tick nothing in the list of data types: this build collects no user data of
any kind. Tick every certification below it. The disclosures are shown to
users and have to match the privacy policy.

**Privacy policy**: https://realstuff.online/privacy

## Distribution

- Free. No purchases of any kind in this build.
- All regions.
- Visibility: start with "Private" and a list of tester emails, then switch to
  "Public" once the testers are happy.

## Test instructions for the reviewer

    No account or sign-in is needed.
    1. Install the extension. Its settings page opens.
    2. Search Google for "how do vaccines work". The AI Overview and the AI Mode tab are hidden. Other results are untouched.
    3. Click the toolbar icon. The popup shows how many items were hidden on the page. Switch "Filter this site" off and the AI Overview returns without a reload.
    4. Open any forum or blog index. Entries that mention AI are replaced by a bar reading "Hidden: mentions AI." with a Show button.
    The extension makes no network requests.

## What changes when Pro ships

A build made with `npm run build:pro` sends the text of long posts to a
classifier service. Before such a build is submitted:

- Data usage: the text of posts is website content, so it has to be declared,
  and the listing and the settings page have to describe the feature
  prominently.
- Privacy policy: add what is sent, to whom, why, and for how long it is kept.
- Permission justification for host access: add the classifier check.
- Distribution: declare the item as offering purchases. The account then also
  needs a physical address.
- Test instructions: give the reviewer a licence key.
