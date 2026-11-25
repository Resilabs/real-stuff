import type { FeatureKey } from './features';

/** True when `host` is `domain` or one of its subdomains. */
export function domainMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain);
}

export function normalizeHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

function anyDomain(host: string, domains: readonly string[]): boolean {
  for (const d of domains) if (domainMatches(host, d)) return true;
  return false;
}

/**
 * `brand.tld` style check for brands that live on many country TLDs (google.de, amazon.co.uk ...).
 * With `rootOnly`, subdomains other than the bare brand host are rejected (aws.amazon.com is not the shop).
 */
function isBrandHost(host: string, brand: string, rootOnly = false): boolean {
  const parts = host.split('.');
  const i = parts.lastIndexOf(brand);
  if (i < 0) return false;
  if (rootOnly && i !== 0) return false;
  const tail = parts.slice(i + 1);
  // brand.tld or brand.co.tld / brand.com.tld
  if (tail.length === 1) return tail[0]!.length >= 2;
  if (tail.length === 2) return ['co', 'com'].includes(tail[0]!) && tail[1]!.length === 2;
  return false;
}

export type SiteId =
  | 'google'
  | 'bing'
  | 'altsearch'
  | 'youtube'
  | 'ytmusic'
  | 'tiktok'
  | 'x'
  | 'instagram'
  | 'facebook'
  | 'threads'
  | 'reddit'
  | 'pinterest'
  | 'linkedin'
  | 'spotify'
  | 'soundcloud'
  | 'applemusic'
  | 'imdb'
  | 'amazon'
  | 'ebay'
  | 'gmail'
  | 'gworkspace'
  | 'microsoft365'
  | 'pdf'
  | 'generic';

export interface SiteClass {
  site: SiteId;
  /** Feature toggle that governs this site. */
  feature: FeatureKey;
  /** Label used in stats ("By platform"). */
  platform: string;
  /**
   * Sites the user opts in to keep working even when the host is on the
   * exclusion list, because the choice was explicit.
   */
  exemptFromExclusions?: boolean;
}

const ALT_SEARCH = ['duckduckgo.com', 'ecosia.org', 'search.brave.com', 'search.yahoo.com'];
const MICROSOFT_365 = [
  'office.com',
  'office365.com',
  'cloud.microsoft',
  'sharepoint.com',
  'live.com',
  'static.microsoft',
  'microsoft.com',
  'officeapps.live.com',
];
const PDF_TOOLS = ['acrobat.adobe.com', 'ilovepdf.com', 'foxit.com', 'xodo.com', 'gonitro.com'];
const GOOGLE_WORKSPACE = ['docs.google.com', 'drive.google.com', 'workspace.google.com'];

/**
 * Map a hostname to the site module and feature toggle that own it.
 * Matching is by registrable domain, never by substring.
 */
export function classifyHost(rawHost: string): SiteClass {
  const host = normalizeHost(rawHost);

  if (host === 'mail.google.com' || domainMatches(host, 'gmail.com')) {
    return { site: 'gmail', feature: 'workspace', platform: 'Gmail', exemptFromExclusions: true };
  }
  if (anyDomain(host, GOOGLE_WORKSPACE)) {
    return { site: 'gworkspace', feature: 'workspace', platform: 'Google Workspace', exemptFromExclusions: true };
  }
  if (host === 'music.youtube.com') return { site: 'ytmusic', feature: 'music', platform: 'YouTube Music' };
  if (domainMatches(host, 'youtube.com') || domainMatches(host, 'youtube-nocookie.com')) {
    return { site: 'youtube', feature: 'youtube', platform: 'YouTube' };
  }
  if (isBrandHost(host, 'google')) return { site: 'google', feature: 'search', platform: 'Google' };
  if (domainMatches(host, 'bing.com')) return { site: 'bing', feature: 'search', platform: 'Bing' };
  if (anyDomain(host, ALT_SEARCH) || host === 'yahoo.com') {
    return { site: 'altsearch', feature: 'search', platform: 'Search' };
  }
  if (domainMatches(host, 'tiktok.com')) return { site: 'tiktok', feature: 'youtube', platform: 'TikTok' };
  if (domainMatches(host, 'x.com') || domainMatches(host, 'twitter.com')) {
    return { site: 'x', feature: 'x', platform: 'X' };
  }
  if (domainMatches(host, 'instagram.com')) return { site: 'instagram', feature: 'meta', platform: 'Instagram' };
  if (domainMatches(host, 'facebook.com')) return { site: 'facebook', feature: 'meta', platform: 'Facebook' };
  if (domainMatches(host, 'threads.com') || domainMatches(host, 'threads.net')) {
    return { site: 'threads', feature: 'meta', platform: 'Threads' };
  }
  if (domainMatches(host, 'reddit.com')) return { site: 'reddit', feature: 'reddit', platform: 'Reddit' };
  if (isBrandHost(host, 'pinterest')) return { site: 'pinterest', feature: 'pinterest', platform: 'Pinterest' };
  if (domainMatches(host, 'linkedin.com')) {
    return { site: 'linkedin', feature: 'linkedin', platform: 'LinkedIn', exemptFromExclusions: true };
  }
  if (domainMatches(host, 'spotify.com')) return { site: 'spotify', feature: 'music', platform: 'Spotify' };
  if (domainMatches(host, 'soundcloud.com')) return { site: 'soundcloud', feature: 'music', platform: 'SoundCloud' };
  if (host === 'music.apple.com') return { site: 'applemusic', feature: 'music', platform: 'Apple Music' };
  if (domainMatches(host, 'imdb.com')) return { site: 'imdb', feature: 'otherSites', platform: 'IMDb' };
  if (isBrandHost(host, 'amazon', true) || (isBrandHost(host, 'amazon') && host.startsWith('smile.'))) {
    return { site: 'amazon', feature: 'shopping', platform: 'Amazon', exemptFromExclusions: true };
  }
  if (isBrandHost(host, 'ebay', true)) {
    return { site: 'ebay', feature: 'shopping', platform: 'eBay', exemptFromExclusions: true };
  }
  if (anyDomain(host, MICROSOFT_365) && !isAiToolHost(host)) {
    return { site: 'microsoft365', feature: 'microsoft365', platform: 'Microsoft 365', exemptFromExclusions: true };
  }
  if (anyDomain(host, PDF_TOOLS)) {
    return { site: 'pdf', feature: 'pdfReaders', platform: 'PDF tools', exemptFromExclusions: true };
  }
  return { site: 'generic', feature: 'otherSites', platform: 'Other sites' };
}

/* -------------------------------------------------------------------------- */
/* News sites: skipped by the generic scanner unless the "news" feature is on. */
/* -------------------------------------------------------------------------- */

export const NEWS_SITES: readonly string[] = [
  'nytimes.com', 'washingtonpost.com', 'wsj.com', 'usatoday.com', 'latimes.com', 'nypost.com',
  'cnn.com', 'foxnews.com', 'nbcnews.com', 'cbsnews.com', 'abcnews.go.com', 'msnbc.com', 'npr.org', 'pbs.org',
  'apnews.com', 'reuters.com', 'bloomberg.com', 'forbes.com', 'businessinsider.com', 'cnbc.com', 'ft.com',
  'economist.com', 'politico.com', 'axios.com', 'thehill.com', 'time.com', 'newsweek.com', 'theatlantic.com',
  'huffpost.com', 'vox.com', 'news.yahoo.com', 'news.google.com',
  'bbc.com', 'bbc.co.uk', 'theguardian.com', 'telegraph.co.uk', 'independent.co.uk', 'dailymail.co.uk',
  'thetimes.co.uk', 'sky.com', 'news.sky.com',
  'cbc.ca', 'ctvnews.ca', 'globalnews.ca', 'theglobeandmail.com', 'thestar.com',
  'aljazeera.com', 'dw.com', 'france24.com', 'euronews.com', 'abc.net.au', 'smh.com.au',
  'timesofindia.indiatimes.com', 'hindustantimes.com', 'ndtv.com', 'thehindu.com',
];

export function isNewsSite(rawHost: string): boolean {
  return anyDomain(normalizeHost(rawHost), NEWS_SITES);
}

/* -------------------------------------------------------------------------- */
/* Exclusions: hosts where filtering is switched off.                          */
/*                                                                            */
/* The idea, as in the reference product, is to stay out of the way on sites   */
/* where AI terms are the whole point (AI tools) or where hiding list rows     */
/* could break real work (consoles, SaaS, travel booking, government).         */
/* The entries below were compiled for this project; see docs/PARITY.md for    */
/* how closely they track the reference list.                                  */
/* -------------------------------------------------------------------------- */

export const EXCLUDED_DOMAINS: Readonly<Record<string, readonly string[]>> = {
  aiPlatforms: [
    'openai.com', 'chatgpt.com', 'sora.com', 'anthropic.com', 'claude.ai', 'claude.com',
    'gemini.google.com', 'aistudio.google.com', 'ai.google.dev', 'notebooklm.google.com', 'labs.google', 'deepmind.google',
    'copilot.microsoft.com', 'copilot.com', 'meta.ai', 'ai.meta.com', 'mistral.ai', 'deepseek.com', 'x.ai', 'grok.com',
    'perplexity.ai', 'poe.com', 'pi.ai', 'inflection.ai', 'you.com', 'phind.com', 'character.ai', 'huggingface.co',
    'cohere.com', 'ai21.com', 'together.ai', 'groq.com', 'replicate.com', 'openrouter.ai', 'ollama.com', 'lmstudio.ai',
    'kagi.com', 'manus.im', 'openclaw.ai', 'qwen.ai', 'moonshot.ai', 'kimi.com', 'z.ai', 'minimax.io',
  ],
  aiWriting: [
    'jasper.ai', 'copy.ai', 'writesonic.com', 'grammarly.com', 'quillbot.com', 'wordtune.com', 'rytr.me', 'sudowrite.com',
    'notion.so', 'notion.com', 'otter.ai', 'fireflies.ai', 'descript.com', 'gamma.app', 'tome.app', 'beautiful.ai',
  ],
  aiMedia: [
    'midjourney.com', 'stability.ai', 'leonardo.ai', 'runwayml.com', 'pika.art', 'lumalabs.ai', 'klingai.com',
    'ideogram.ai', 'krea.ai', 'civitai.com', 'playground.com', 'firefly.adobe.com', 'elevenlabs.io', 'suno.com',
    'udio.com', 'heygen.com', 'synthesia.io', 'd-id.com', 'kaiber.ai', 'flux1.ai', 'recraft.ai',
  ],
  aiDev: [
    'platform.openai.com', 'console.anthropic.com', 'platform.claude.com', 'cursor.com', 'cursor.sh', 'windsurf.com',
    'codeium.com', 'tabnine.com', 'replit.com', 'v0.dev', 'v0.app', 'bolt.new', 'lovable.dev', 'langchain.com',
    'llamaindex.ai', 'wandb.ai', 'kaggle.com', 'colab.research.google.com', 'modal.com', 'pinecone.io',
  ],
  reference: [
    'wikipedia.org', 'wiktionary.org', 'wikimedia.org', 'britannica.com', 'merriam-webster.com', 'dictionary.com',
    'thesaurus.com', 'cambridge.org', 'oxfordlearnersdictionaries.com', 'collinsdictionary.com', 'wordreference.com',
    'deepl.com', 'translate.google.com', 'linguee.com', 'reverso.net', 'wolframalpha.com', 'archive.org',
    'scholar.google.com', 'arxiv.org', 'stackexchange.com',
  ],
  developer: [
    'github.com', 'gitlab.com', 'bitbucket.org', 'stackoverflow.com', 'npmjs.com', 'pypi.org', 'sourceforge.net',
    'codepen.io', 'codesandbox.io', 'jsfiddle.net', 'dev.to', 'hashnode.com', 'developer.mozilla.org', 'readthedocs.io',
    'docker.com', 'vercel.com', 'netlify.com', 'render.com', 'railway.app', 'fly.io', 'heroku.com',
  ],
  cloud: [
    'aws.amazon.com', 'console.aws.amazon.com', 'amazonaws.com', 'azure.com', 'portal.azure.com', 'azure.microsoft.com',
    'learn.microsoft.com', 'visualstudio.com', 'cloud.google.com', 'console.cloud.google.com', 'firebase.google.com',
    'digitalocean.com', 'linode.com', 'cloudflare.com', 'oracle.com', 'ibm.com', 'alibabacloud.com', 'hetzner.com',
    'vultr.com', 'supabase.com', 'mongodb.com', 'planetscale.com', 'neon.tech', 'redis.io', 'snowflake.com',
    'databricks.com', 'elastic.co', 'datadoghq.com', 'grafana.com', 'sentry.io', 'newrelic.com',
  ],
  productivity: [
    'calendar.google.com', 'meet.google.com', 'sheets.google.com', 'slides.google.com', 'forms.google.com',
    'keep.google.com', 'chat.google.com', 'sites.google.com', 'admin.google.com',
    'teams.microsoft.com', 'onedrive.com', 'onenote.com',
    'dropbox.com', 'box.com', 'icloud.com', 'mega.nz', 'pcloud.com', 'wetransfer.com', 'sync.com',
    'evernote.com', 'obsidian.md', 'roamresearch.com', 'coda.io', 'airtable.com', 'craft.do', 'logseq.com',
    'figma.com', 'canva.com', 'miro.com', 'adobe.com', 'sketch.com', 'framer.com', 'webflow.com', 'invisionapp.com',
    'zoom.us', 'slack.com', 'discord.com', 'webex.com', 'gotomeeting.com', 'whereby.com', 'loom.com',
    'calendly.com', 'doodle.com', 'typeform.com', 'surveymonkey.com', 'jotform.com',
  ],
  business: [
    'salesforce.com', 'force.com', 'hubspot.com', 'zoho.com', 'pipedrive.com', 'dynamics.com', 'freshworks.com',
    'zendesk.com', 'intercom.com', 'freshdesk.com', 'helpscout.com', 'drift.com', 'crisp.chat', 'front.com',
    'atlassian.com', 'atlassian.net', 'jira.com', 'trello.com', 'asana.com', 'monday.com', 'clickup.com', 'linear.app',
    'basecamp.com', 'wrike.com', 'smartsheet.com', 'teamwork.com', 'notion.site', 'height.app', 'shortcut.com',
    'zapier.com', 'make.com', 'ifttt.com', 'n8n.io', 'workato.com', 'retool.com',
    'analytics.google.com', 'ads.google.com', 'search.google.com', 'mixpanel.com', 'amplitude.com', 'segment.com',
    'hotjar.com', 'mailchimp.com', 'klaviyo.com', 'sendgrid.com', 'semrush.com', 'ahrefs.com', 'moz.com',
    'shopify.com', 'bigcommerce.com', 'squarespace.com', 'wix.com', 'wordpress.com', 'stripe.com', 'paypal.com',
    'squareup.com', 'gumroad.com',
    'hootsuite.com', 'buffer.com', 'sproutsocial.com', 'later.com',
    'workday.com', 'bamboohr.com', 'greenhouse.io', 'lever.co', 'gusto.com', 'rippling.com', 'adp.com', 'deel.com',
    'confluence.com', 'gitbook.com', 'readme.com', 'docusign.com', 'pandadoc.com', 'hellosign.com',
    'quickbooks.intuit.com', 'intuit.com', 'xero.com', 'freshbooks.com', 'wave.com', 'expensify.com', 'brex.com',
    'toggl.com', 'harvestapp.com', 'clockify.me', 'rescuetime.com',
    '1password.com', 'lastpass.com', 'bitwarden.com', 'dashlane.com', 'okta.com', 'auth0.com', 'duo.com',
    'nordvpn.com', 'expressvpn.com', 'protonvpn.com', 'proton.me', 'surfshark.com', 'mullvad.net',
  ],
  education: [
    'coursera.org', 'udemy.com', 'edx.org', 'khanacademy.org', 'duolingo.com', 'udacity.com', 'pluralsight.com',
    'skillshare.com', 'codecademy.com', 'brilliant.org', 'instructure.com', 'blackboard.com', 'moodle.org', 'quizlet.com',
  ],
  travel: [
    'amtrak.com', 'viarail.ca', 'thetrainline.com', 'nationalrail.co.uk', 'eurostar.com', 'bahn.de', 'sncf-connect.com',
    'trenitalia.com', 'renfe.com', 'sbb.ch', 'oebb.at', 'ns.nl', 'raileurope.com', 'irctc.co.in', 'jreast.co.jp',
    'greyhound.com', 'flixbus.com', 'megabus.com', 'busbud.com', 'nationalexpress.com',
    'united.com', 'delta.com', 'aa.com', 'southwest.com', 'jetblue.com', 'alaskaair.com', 'aircanada.com', 'westjet.com',
    'britishairways.com', 'lufthansa.com', 'airfrance.com', 'klm.com', 'ryanair.com', 'easyjet.com', 'emirates.com',
    'qatarairways.com', 'singaporeair.com', 'qantas.com', 'turkishairlines.com', 'etihad.com', 'airindia.com',
    'skyscanner.com', 'skyscanner.net', 'kayak.com', 'expedia.com', 'booking.com', 'flights.google.com',
  ],
  streaming: [
    'netflix.com', 'hulu.com', 'primevideo.com', 'disneyplus.com', 'max.com', 'hbomax.com', 'paramountplus.com',
    'peacocktv.com', 'tv.apple.com', 'crunchyroll.com', 'twitch.tv', 'kick.com', 'vimeo.com', 'dailymotion.com',
    'tubi.tv', 'pluto.tv', 'roku.com', 'fubo.tv', 'sling.com', 'directv.com', 'starz.com', 'mubi.com',
    'criterionchannel.com', 'curiositystream.com', 'discoveryplus.com', 'britbox.com', 'acorn.tv', 'shudder.com',
    'hidive.com', 'amcplus.com', 'espn.com', 'nba.com', 'nfl.com', 'mlb.com', 'nhl.com', 'dazn.com', 'tv.youtube.com',
  ],
  community: ['archiveofourown.org'],
};

/** Public-sector hosts, matched by suffix. */
const GOVERNMENT_SUFFIXES = [
  '.gov', '.mil', '.gov.uk', '.nhs.uk', '.parliament.uk', '.gc.ca', '.canada.ca', '.gov.au', '.govt.nz', '.gov.in',
  '.europa.eu', '.gouv.fr', '.bund.de', '.gov.ie', '.gov.it', '.gob.es', '.gov.pl', '.overheid.nl', '.rijksoverheid.nl',
  '.gov.se', '.regeringen.se', '.gov.pt', '.gov.gr', '.gv.at', '.admin.ch', '.belgium.be', '.gov.cz', '.gov.hu',
  '.gov.ro', '.gov.bg', '.gov.si', '.gov.sk', '.gov.hr', '.gov.lt', '.gov.lv', '.gov.ee', '.gov.fi', '.gov.dk',
  '.gouvernement.lu', '.gov.mt', '.gov.cy',
];

const EXCLUDED_FLAT: readonly string[] = Object.values(EXCLUDED_DOMAINS).flat();

/** Path-specific AI surfaces on otherwise ordinary hosts. */
function isExcludedPath(host: string, path: string): boolean {
  const p = path.toLowerCase();
  if (host === 'bing.com' && (p.startsWith('/chat') || p.startsWith('/copilot'))) return true;
  if (host === 'github.com' && p.startsWith('/features/copilot')) return true;
  return false;
}

const AI_TOOL_CATEGORIES = ['aiPlatforms', 'aiWriting', 'aiMedia', 'aiDev'] as const;

/** Hosts that are AI products themselves. Nothing runs there, including modules that are switched on by hand. */
export function isAiToolHost(rawHost: string): boolean {
  const host = normalizeHost(rawHost);
  for (const category of AI_TOOL_CATEGORIES) {
    if (anyDomain(host, EXCLUDED_DOMAINS[category] ?? [])) return true;
  }
  return false;
}

const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home', '.corp', '.test', '.example', '.invalid'];

/**
 * Hosts that are not public websites: this machine, a private network, or a
 * development server. Hiding rows there can only get in the way of work.
 */
export function isPrivateHost(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost') return true;
  if (host.includes(':')) return true; // IPv6 literal
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true; // IPv4 literal
  if (!host.includes('.')) return true; // single-label intranet name
  return PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function isExcludedHost(rawHost: string, path = '/'): boolean {
  if (isPrivateHost(rawHost)) return true;
  const host = normalizeHost(rawHost);
  if (anyDomain(host, EXCLUDED_FLAT)) return true;
  const dotted = '.' + host;
  for (const suffix of GOVERNMENT_SUFFIXES) if (dotted.endsWith(suffix)) return true;
  return isExcludedPath(host, path);
}

export const EXCLUDED_DOMAIN_COUNT = EXCLUDED_FLAT.length;
