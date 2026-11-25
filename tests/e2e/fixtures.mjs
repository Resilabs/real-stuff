// Fixture pages for the browser test, keyed by host. Each returns HTML for a path.
// The markup imitates only the hooks the extension looks for; it is not a copy of the real sites.

const filler = 'We walked the coast path and counted the boats in the harbour. '.repeat(8);

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

export const FIXTURES = {
  'blog.example.org': () =>
    page(
      'Blog',
      `<main>
        <article id="a1" class="post" style="height:80px"><h2>How we scaled Postgres</h2></article>
        <article id="a2" class="post" style="height:80px"><h2>Our new AI assistant is here</h2></article>
        <article id="a3" class="post" style="height:80px"><h2>Notes on woodworking</h2></article>
      </main>`,
    ),

  'www.youtube.com': () =>
    page(
      'YouTube',
      `<ytd-rich-item-renderer id="v1" style="display:block"><a href="/watch?v=v1">Restoring a road bike</a>
         <ytd-channel-name><a href="/@bikeshed">Bike Shed</a></ytd-channel-name></ytd-rich-item-renderer>
       <ytd-rich-item-renderer id="v2" style="display:block"><a href="/watch?v=v2">I let ChatGPT plan my week</a>
         <ytd-channel-name><a href="/@dailyvlogs">Daily Vlogs</a></ytd-channel-name></ytd-rich-item-renderer>
       <ytd-rich-item-renderer id="v3" style="display:block"><a href="/watch?v=v3">Rainy night beats</a>
         <ytd-channel-name><a href="/@YT_HANDLE">A listed channel</a></ytd-channel-name></ytd-rich-item-renderer>
       <button id="ask" aria-label="Ask">Ask</button>`,
    ),

  'www.google.com': () =>
    page(
      'Search',
      `<div id="rcnt"><div id="center_col"><div id="rso">
         <div id="ov"><div><h1>AI Overview</h1><p>Generated answer</p></div></div>
         <div id="r1"><a href="https://example.org"><h3>Example result</h3></a></div>
         <div id="paa"><div role="heading" aria-level="2" id="paa-h">People also ask</div></div>
         <div id="img1" data-attrid="images universal" data-lpage="https://IMAGE_HOST/some/page">x</div>
         <div id="img2" data-attrid="images universal" data-lpage="https://photos.example.org/castle">y</div>
       </div></div></div>`,
    ),

  'x.com': () =>
    page(
      'X',
      `<a id="grok" aria-label="Grok" href="/i/grok">Grok</a>
       <article id="t1" data-testid="tweet"><div data-testid="tweetText">Just shipped my new AI agent</div></article>
       <article id="t2" data-testid="tweet"><div data-testid="tweetText">Lovely weather in Lisbon</div></article>
       <div style="height:1600px"></div>
       <article id="t3" data-testid="tweet"><div data-testid="tweetText">Let us delve into the rich tapestry of coastal walks. ${filler}</div></article>
       <article id="t4" data-testid="tweet"><div data-testid="tweetText">${filler}</div></article>`,
    ),

  'open.spotify.com': () =>
    page(
      'Spotify',
      `<div id="row1" data-testid="tracklist-row"><a href="/artist/SPOTIFY_ARTIST">Listed artist</a></div>
       <div id="row2" data-testid="tracklist-row"><a href="/artist/BBBBBBBBBBBBBBBBBBBBBB">Other artist</a></div>`,
    ),

  'chatgpt.com': () =>
    page('Excluded', `<article id="e1" class="post"><h2>AI one</h2></article><article id="e2" class="post"><h2>AI two</h2></article>`),

  'www.amazon.com': () => page('Shop', `<div id="rufus"><div id="nav-rufus-disco">Ask Rufus</div></div><div id="product">A kettle</div>`),
};
