import { parseLine } from '../shared/cosmetic-syntax';
import { FEATURES, featureInfo, type FeatureGroup, type FeatureInfo, type FeatureKey } from '../shared/features';
import { hasFeature } from '../shared/gate';
import { normalizeHost } from '../shared/hosts';
import type { DataInfo } from '../shared/messages';
import { BUILT_IN_SERVICE, CLASSIFIER_SITES, REVIEW, loadPro, savePro, serviceBase, type ProState } from '../shared/pro';
import {
  LIMITS,
  STORAGE_KEYS,
  allDaySchedule,
  featureToggled,
  loadLists,
  loadSettings,
  saveLists,
  saveSettings,
  type KeywordMode,
  type Schedule,
  type Settings,
  type UserLists,
} from '../shared/settings';
import { el, fmt, masterState, minutesToTime, send, setMaster, setSwitch, timeToMinutes } from './common';

const app = document.getElementById('app') as HTMLElement;
const master = document.getElementById('master') as HTMLButtonElement;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const KIND_LABELS: Record<string, string> = {
  'ai-answer': 'AI answers',
  'ai-feature': 'AI features',
  video: 'Videos',
  post: 'Posts',
  result: 'Search results',
  image: 'Images',
  track: 'Tracks',
  email: 'Emails',
  item: 'Other items',
};
const SITE_OFF_PREFIX = STORAGE_KEYS.siteOff('');

type ListKey = 'keywords' | 'ytBlocked' | 'ytAllowed' | 'allowPhrases';

let settings: Settings;
let lists: UserLists;
let pro: ProState;
let sitesOff: string[] = [];

/* --------------------------------- helpers --------------------------------- */

function section(id: string, title: string, lead: string, children: (Node | string)[]): HTMLElement {
  return el('section', { id }, [el('h2', {}, [title]), el('p', { class: 'lead' }, [lead]), ...children]);
}

function toggle(on: boolean, label: string, onChange: (next: boolean) => void, disabled = false): HTMLButtonElement {
  const button = el('button', { class: 'switch', role: 'switch', type: 'button', 'aria-label': label });
  setSwitch(button, on, disabled);
  button.addEventListener('click', () => onChange(button.getAttribute('aria-checked') !== 'true'));
  return button;
}

async function patch(change: (current: Settings) => Settings): Promise<void> {
  settings = change(await loadSettings());
  await saveSettings(settings);
}

function row(title: string, hint: string, control: Node): HTMLElement {
  return el('div', { class: 'item' }, [el('div', {}, [el('div', { class: 'title' }, [title]), el('div', { class: 'hint' }, [hint])]), control]);
}

function featureRow(info: FeatureInfo, locked = false): HTMLElement {
  return row(
    info.title,
    info.hint,
    toggle(
      featureToggled(settings, info.key) && !locked,
      info.title,
      (next) => void patch((s) => ({ ...s, features: { ...s.features, [info.key]: next } })),
      locked,
    ),
  );
}

const group = (name: FeatureGroup) => FEATURES.filter((f) => f.group === name).map((info) => featureRow(info));
const featureSwitch = (key: FeatureKey) => featureRow(featureInfo(key));

/* --------------------------------- sections -------------------------------- */

function strictnessSection(): HTMLElement {
  const mode = el('select', { 'aria-label': 'Keyword matching' }, [
    el('option', { value: 'balanced' }, ['Balanced']),
    el('option', { value: 'strict' }, ['Strict']),
  ]);
  mode.value = settings.keywordMode;
  mode.addEventListener('change', () => void patch((s) => ({ ...s, keywordMode: mode.value as KeywordMode })));
  return section('strictness', 'How strict', 'Where the line sits between hiding too much and too little.', [
    row(
      'Keyword matching',
      'Balanced ignores names that are also ordinary words (Claude, Gemini, Bard, Llama) unless a version number or a second such name is with them. Strict hides on every mention.',
      mode,
    ),
    row(
      'Leave a Show bar on other websites',
      'On sites without their own rules a keyword match is only a guess, so the hidden entry can be brought back with one click.',
      toggle(settings.placeholders, 'Leave a Show bar', (next) => void patch((s) => ({ ...s, placeholders: next }))),
    ),
    ...group('strict'),
  ]);
}

function listEditor(label: string, hint: string, key: ListKey, maxItems: number, maxLength: number, enabled: boolean): HTMLElement {
  const values = lists[key];
  const input = el('input', { type: 'text', maxlength: String(maxLength), placeholder: hint, 'aria-label': label });
  const add = el('button', { class: 'btn', type: 'button' }, ['Add']);
  input.disabled = add.disabled = !enabled || values.length >= maxItems;
  const commit = () => {
    const text = input.value.trim().slice(0, maxLength);
    if (!text || values.some((v) => v.toLowerCase() === text.toLowerCase())) {
      input.value = '';
      return;
    }
    void loadLists().then((current) => saveLists({ ...current, [key]: [...current[key], text] }));
  };
  add.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  const chips = el(
    'div',
    { class: 'chips' },
    values.map((value) => {
      const remove = el('button', { type: 'button', 'aria-label': `Remove ${value}` }, ['×']);
      remove.addEventListener('click', () => {
        void loadLists().then((current) => saveLists({ ...current, [key]: current[key].filter((v) => v !== value) }));
      });
      return el('span', { class: 'chip' }, [value, remove]);
    }),
  );
  return el('div', { class: 'field' }, [
    el('label', {}, [`${label} `, el('span', { class: 'muted small num' }, [`${values.length}/${maxItems}`])]),
    el('div', { class: 'adder' }, [input, add]),
    chips,
  ]);
}

function listsSection(): HTMLElement {
  const enabled = hasFeature(settings, 'customLists');
  return section(
    'lists',
    'Keywords and channels',
    'Keywords are matched as whole words, ignoring case, on every site that is filtered. They are ignored while you are searching for that word yourself.',
    [
      featureSwitch('customLists'),
      listEditor('Keywords to hide', 'for example: prompt engineering', 'keywords', LIMITS.keywords, LIMITS.keywordLength, enabled),
      listEditor('YouTube channels to always hide', 'channel name, as shown on YouTube', 'ytBlocked', LIMITS.channels, LIMITS.channelLength, enabled),
      listEditor('YouTube channels to always show', 'channel name, as shown on YouTube', 'ytAllowed', LIMITS.channels, LIMITS.channelLength, enabled),
      listEditor('Phrases that are never an AI mention', 'for example: Claude Monet', 'allowPhrases', LIMITS.allowPhrases, LIMITS.allowPhraseLength, true),
    ],
  );
}

function sitesSection(): HTMLElement {
  const input = el('input', { type: 'text', placeholder: 'example.com', 'aria-label': 'Site to leave alone' });
  const add = el('button', { class: 'btn', type: 'button' }, ['Add']);
  const commit = () => {
    const host = normalizeHost(input.value.trim().replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0] ?? '');
    if (host && /^[a-z0-9.-]+$/.test(host)) void chrome.storage.local.set({ [STORAGE_KEYS.siteOff(host)]: true });
    else input.value = '';
  };
  add.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  const chips = el(
    'div',
    { class: 'chips' },
    sitesOff.map((host) => {
      const remove = el('button', { type: 'button', 'aria-label': `Filter ${host} again` }, ['×']);
      remove.addEventListener('click', () => void chrome.storage.local.remove(STORAGE_KEYS.siteOff(host)));
      return el('span', { class: 'chip' }, [host, remove]);
    }),
  );
  return section(
    'sites',
    'Never filter here',
    'Sites you switched off, from the popup or here. Real Stuff also stands down by itself on AI tools, work apps, streaming services, government sites and anything on your own network.',
    [el('div', { class: 'adder' }, [input, add]), chips],
  );
}

function rulesSection(): HTMLElement {
  const area = el('textarea', { spellcheck: 'false', 'aria-label': 'My rules', placeholder: 'example.com##.ai-summary\nexample.org#?#button:has-text(Ask AI)' });
  area.value = lists.myRules;
  const message = el('div', { class: 'msg', role: 'status' });
  const describe = (text: string) => {
    let ok = 0;
    let skipped = 0;
    for (const line of text.split(/\r?\n/)) {
      const result = parseLine(line);
      if (result.ok) ok++;
      else if (result.reason !== 'comment') skipped++;
    }
    return skipped ? `${ok} rule(s) in use, ${skipped} line(s) not understood and ignored.` : `${ok} rule(s) in use.`;
  };
  message.textContent = lists.myRules.trim() ? describe(lists.myRules) : '';
  const save = el('button', { class: 'btn primary', type: 'button' }, ['Save rules']);
  save.addEventListener('click', () => {
    const text = area.value.slice(0, LIMITS.myRulesLength);
    void loadLists()
      .then((current) => saveLists({ ...current, myRules: text }))
      .then(() => {
        message.textContent = `Saved. ${describe(text)}`;
      });
  });
  return section(
    'rules',
    'My rules',
    'Hide anything else yourself. One rule per line, written the way uBlock Origin writes cosmetic filters: a site, two hash signs, then a CSS selector. Lines that start with an exclamation mark are comments. Rules apply wherever Real Stuff is switched on, including sites it otherwise leaves alone.',
    [area, el('div', { class: 'field' }, [save]), message],
  );
}

function scheduleSection(): HTMLElement {
  const enabled = hasFeature(settings, 'schedule');
  const save = (next: Schedule) => void patch((s) => ({ ...s, schedule: next }));
  const rows = settings.schedule.map((day, index) => {
    const start = el('input', { type: 'time', value: minutesToTime(day.start), 'aria-label': `${DAY_NAMES[index]} start` });
    const end = el('input', { type: 'time', value: minutesToTime(day.end - 1), 'aria-label': `${DAY_NAMES[index]} end` });
    start.disabled = end.disabled = !enabled || !day.on;
    const commit = () => {
      const from = timeToMinutes(start.value);
      const until = timeToMinutes(end.value);
      if (from === null || until === null) return;
      const next = settings.schedule.map((d) => ({ ...d }));
      // The end time is inclusive in the form ("23:59" means the whole day) and exclusive in storage.
      next[index] = { on: day.on, start: from, end: Math.max(from + 1, until + 1) };
      save(next);
    };
    start.addEventListener('change', commit);
    end.addEventListener('change', commit);
    const dayToggle = toggle(
      day.on,
      `Filter on ${DAY_NAMES[index]}`,
      (on) => {
        const next = settings.schedule.map((d) => ({ ...d }));
        next[index] = { ...day, on };
        save(next);
      },
      !enabled,
    );
    return el('tr', {}, [el('td', { class: 'day' }, [DAY_NAMES[index] ?? '']), el('td', {}, [dayToggle]), el('td', {}, [start, ' to ', end])]);
  });

  const preset = (label: string, make: () => Schedule) => {
    const button = el('button', { class: 'btn', type: 'button' }, [label]);
    button.disabled = !enabled;
    button.addEventListener('click', () => save(make()));
    return button;
  };
  const everyDay = (start: number, end: number) => () => Array.from({ length: 7 }, () => ({ on: true, start, end }));

  return section(
    'schedule',
    'Schedule',
    'Filtering runs only inside these hours. Flipping the main switch by hand overrides the schedule until the schedule next agrees with it.',
    [
      featureSwitch('schedule'),
      el('table', { class: 'days' }, rows),
      el('div', { class: 'presets' }, [
        preset('Work hours (09:00 to 17:00)', everyDay(9 * 60, 17 * 60)),
        preset('Evenings (18:00 to 23:59)', everyDay(18 * 60, 1440)),
        preset('All day', allDaySchedule),
      ]),
    ],
  );
}

const SITE_NAMES: Record<string, string> = { x: 'X', reddit: 'Reddit', linkedin: 'LinkedIn' };

function proSection(): HTMLElement {
  const active = pro.plan === 'pro';
  const key = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste your licence key', 'aria-label': 'Licence key' });
  key.value = pro.key;
  const service = el('input', { type: 'url', spellcheck: 'false', placeholder: BUILT_IN_SERVICE || 'https://', 'aria-label': 'Classifier service address' });
  service.value = pro.service;

  const status = active ? pro.note || 'Pro is active.' : pro.key ? pro.note || 'This key has not been checked yet.' : 'You are on the free plan.';
  const message = el('div', { class: active ? 'msg ok' : 'msg', role: 'status' }, [status]);
  const check = el('button', { class: 'btn primary', type: 'button' }, ['Save and check']);
  check.addEventListener('click', () => {
    check.disabled = true;
    message.textContent = 'Checking...';
    void savePro({ ...pro, key: key.value, service: service.value })
      .then(() => send({ t: 'pro-check' }))
      .then((result) => {
        // Saving re-renders this page; this covers the case where nothing changed.
        check.disabled = false;
        if (result) message.textContent = result.note || (result.plan === 'pro' ? 'Pro is active.' : 'You are on the free plan.');
      });
  });

  const sites = CLASSIFIER_SITES.map((site) => SITE_NAMES[site] ?? site).join(', ');
  const usable = serviceBase(pro) !== null;
  return section(
    'pro',
    'Real Stuff Pro',
    'Everything above is free and runs on your device. Pro adds a second opinion from a classifier: a model trained to tell AI-made content from the real stuff, for posts that carry no label and mention no keyword.',
    [
      featureRow(featureInfo('classifier'), !active),
      el('p', { class: 'small muted' }, [
        `What leaves your browser when this is on: the text of long posts (${REVIEW.minChars} characters or more, cut at ${fmt.format(REVIEW.maxChars)}) in the feeds of ${sites}, together with your licence key. Nothing else is sent: no addresses, no names, no browsing history, nothing from mail, documents or other sites. A classifier can be wrong, so anything it hides stays one click away behind a Show bar.`,
      ]),
      el('div', { class: 'field' }, [el('label', {}, ['Licence key']), key]),
      el('div', { class: 'field' }, [
        el('label', {}, ['Classifier service ', el('span', { class: 'muted small' }, [BUILT_IN_SERVICE ? '(leave empty for the official one)' : '(for development: this release has no official one yet)'])]),
        service,
      ]),
      el('div', { class: 'field' }, [check]),
      message,
      ...(pro.key && !usable ? [el('p', { class: 'small muted' }, ['Without a usable service address, nothing is sent anywhere.'])] : []),
    ],
  );
}

function statTile(value: string, label: string): HTMLElement {
  return el('div', { class: 'stat' }, [el('div', { class: 'v num' }, [value]), el('div', { class: 'small muted' }, [label])]);
}

function breakdown(title: string, data: Record<string, number>, labels: Record<string, string> = {}): HTMLElement {
  const rows = Object.entries(data)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([key, count]) => el('div', {}, [el('span', {}, [labels[key] ?? key]), el('span', { class: 'num muted' }, [fmt.format(count)])]));
  return el('div', {}, [
    el('h3', { class: 'small muted' }, [title]),
    el('div', { class: 'bars' }, rows.length ? rows : [el('div', { class: 'muted' }, ['Nothing yet'])]),
  ]);
}

async function statsSection(): Promise<HTMLElement> {
  const stats = await send({ t: 'stats' });
  const reset = el('button', { class: 'btn danger', type: 'button' }, ['Reset statistics']);
  reset.addEventListener('click', () => {
    if (reset.dataset.armed !== '1') {
      reset.dataset.armed = '1';
      reset.textContent = 'Click again to confirm';
      return;
    }
    void send({ t: 'stats-reset' }).then(() => refreshStats());
  });
  if (!stats) {
    return section('stats', 'Statistics', 'Counts are kept on this device only.', [el('p', { class: 'muted' }, ['Statistics are unavailable right now.'])]);
  }
  return section('stats', 'Statistics', 'Counts are kept on this device only.', [
    el('div', { class: 'stats' }, [
      statTile(fmt.format(stats.today), 'Today'),
      statTile(fmt.format(stats.week), 'This week'),
      statTile(fmt.format(stats.month), 'This month'),
      statTile(fmt.format(stats.total), 'All time'),
    ]),
    el('div', { class: 'cols' }, [breakdown('By site', stats.byPlatform), breakdown('By type', stats.byKind, KIND_LABELS)]),
    el('div', { class: 'field' }, [reset]),
  ]);
}

function dataSection(info: DataInfo | null): HTMLElement {
  if (!info) return section('data', 'Lists and sources', 'Bundled blocklists.', [el('p', { class: 'muted' }, ['Unavailable right now.'])]);
  const numbers: [string, number][] = [
    ['Rules for AI features', info.cosmeticRules],
    ['YouTube channels', info.ytHandles],
    ['Spotify artists', info.spotifyArtists],
    ['Apple Music artists', info.appleArtists],
    ['Artist and channel names', info.artistNames],
    ['YouTube music channel ids', info.ytChannelIds],
    ['AI-assisted artists (strict)', info.assistedArtists],
    ['AI image sites', info.imageEntries],
    ['Mixed image sites (strict)', info.strictImageEntries],
  ];
  return section('data', 'Lists and sources', 'What is bundled with this build. All lookups happen on your device.', [
    el(
      'div',
      { class: 'bars' },
      numbers.map(([label, value]) => el('div', {}, [el('span', {}, [label]), el('span', { class: 'num muted' }, [fmt.format(value)])])),
    ),
    el('table', { class: 'plain' }, [
      el('tr', {}, [el('th', {}, ['Source']), el('th', {}, ['Licence']), el('th', {}, ['Version'])]),
      ...info.sources.map((source) =>
        el('tr', {}, [
          el('td', {}, [source.url ? el('a', { href: source.url, target: '_blank', rel: 'noreferrer' }, [source.name]) : source.name]),
          el('td', {}, [source.license]),
          el('td', { class: 'num muted' }, [source.commit.slice(0, 10)]),
        ]),
      ),
    ]),
  ]);
}

/* ---------------------------------- render --------------------------------- */

let dataInfoCache: DataInfo | null = null;

async function refreshStats(): Promise<void> {
  const fresh = await statsSection();
  const current = document.getElementById('stats');
  if (current) current.replaceWith(fresh);
}

async function render(): Promise<void> {
  const state = await masterState();
  settings = state.settings;
  lists = await loadLists();
  pro = await loadPro();
  const stored = await chrome.storage.local.get(null);
  sitesOff = Object.keys(stored)
    .filter((key) => key.startsWith(SITE_OFF_PREFIX) && stored[key] === true)
    .map((key) => key.slice(SITE_OFF_PREFIX.length))
    .sort();
  setSwitch(master, state.on);
  dataInfoCache ??= await send({ t: 'data-info' });

  const scroll = window.scrollY;
  // Keep text that is being typed when another tab changes a setting.
  const draft = (document.querySelector('#rules textarea') as HTMLTextAreaElement | null)?.value;
  const proDrafts = [...document.querySelectorAll<HTMLInputElement>('#pro input')].map((input) => input.value);
  app.replaceChildren(
    section('core', 'What to hide', 'Each switch covers one group of sites.', group('core')),
    section('more', 'More sites', 'Off until you switch them on.', group('more')),
    strictnessSection(),
    listsSection(),
    sitesSection(),
    rulesSection(),
    scheduleSection(),
    proSection(),
    await statsSection(),
    dataSection(dataInfoCache),
  );
  const area = document.querySelector('#rules textarea') as HTMLTextAreaElement | null;
  if (area && draft !== undefined && draft !== lists.myRules) area.value = draft;
  // Same for a key that is half typed. After "Save and check" the saved values win.
  const saved = [pro.key, pro.service];
  document.querySelectorAll<HTMLInputElement>('#pro input').forEach((input, i) => {
    const typed = proDrafts[i];
    if (typed !== undefined && typed !== '' && typed.trim() !== saved[i]) input.value = typed;
  });
  window.scrollTo({ top: scroll });
}

master.addEventListener('click', () => void setMaster(master.getAttribute('aria-checked') !== 'true'));

let timer: ReturnType<typeof setTimeout> | null = null;
chrome.storage.onChanged.addListener((changes) => {
  const keys = Object.keys(changes);
  if (keys.every((key) => key === STORAGE_KEYS.stats)) {
    void refreshStats();
    return;
  }
  if (keys.every((key) => key.startsWith('off:page:') || key.startsWith('classifier:'))) return; // not shown here
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void render(), 60);
});

void render().then(() => {
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
