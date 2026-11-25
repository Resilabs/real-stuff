import { FEATURES, type FeatureInfo } from '../shared/features';
import { hasFeature, planAllows } from '../shared/gate';
import type { DataInfo } from '../shared/messages';
import {
  LIMITS,
  STORAGE_KEYS,
  allDaySchedule,
  featureToggled,
  loadLists,
  loadSettings,
  saveLists,
  saveSettings,
  type Schedule,
  type Settings,
  type UserLists,
} from '../shared/settings';
import { applyTheme, el, fmt, masterState, minutesToTime, send, setMaster, setSwitch, timeToMinutes } from './common';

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

let settings: Settings;
let lists: UserLists;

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

function featureRow(info: FeatureInfo): HTMLElement {
  const allowed = planAllows(settings, info.key);
  const on = allowed && featureToggled(settings, info.key);
  const title = el('div', { class: 'title' }, [info.title]);
  if (info.tier === 'pro') title.append(' ', el('span', { class: 'tag' }, ['PRO']));
  if (info.extra) title.append(' ', el('span', { class: 'tag' }, ['EXTRA']));
  return el('div', { class: allowed ? 'item' : 'item locked' }, [
    el('div', {}, [title, el('div', { class: 'hint' }, [info.hint])]),
    toggle(
      on,
      info.title,
      (next) => void patch((s) => ({ ...s, features: { ...s.features, [info.key]: next } })),
      !allowed,
    ),
  ]);
}

/* --------------------------------- sections -------------------------------- */

function planSection(): HTMLElement {
  const option = (value: 'free' | 'pro', title: string, hint: string) => {
    const input = el('input', { type: 'radio', name: 'plan', value });
    input.checked = settings.plan === value;
    input.addEventListener('change', () => void patch((s) => ({ ...s, plan: value })));
    return el('label', {}, [input, el('span', {}, [el('b', {}, [title]), el('div', { class: 'hint muted small' }, [hint])])]);
  };
  return section(
    'plan',
    'Plan',
    'This build has no billing. The plan is a local switch that unlocks the features the reference product sells as Pro.',
    [
      el('div', { class: 'plan' }, [
        option('free', 'Free', 'Search, video, social and music filtering.'),
        option('pro', 'Pro', 'Adds detection services, custom lists, work apps, shopping, news and scheduling.'),
      ]),
    ],
  );
}

function featureSection(id: string, title: string, lead: string, pick: (f: FeatureInfo) => boolean): HTMLElement {
  return section(id, title, lead, FEATURES.filter(pick).map(featureRow));
}

function listEditor(
  label: string,
  hint: string,
  key: keyof UserLists,
  maxItems: number,
  maxLength: number,
  enabled: boolean,
): HTMLElement {
  const values = lists[key];
  const input = el('input', { type: 'text', maxlength: String(maxLength), placeholder: hint, 'aria-label': label });
  const add = el('button', { class: 'btn', type: 'button' }, ['Add']);
  const full = values.length >= maxItems;
  input.disabled = add.disabled = !enabled || full;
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
  const lead = enabled
    ? 'Keywords are matched as whole words, ignoring case, on every site that is filtered. They are ignored while you are searching for that word yourself.'
    : 'Turn on "Custom keywords and YouTube channel lists" under Pro features to use these lists.';
  return section('lists', 'Keywords and channels', lead, [
    listEditor('Keywords to hide', 'for example: prompt engineering', 'keywords', LIMITS.keywords, LIMITS.keywordLength, enabled),
    listEditor('YouTube channels to always hide', 'channel name, as shown on YouTube', 'ytBlocked', LIMITS.channels, LIMITS.channelLength, enabled),
    listEditor('YouTube channels to always show', 'channel name, as shown on YouTube', 'ytAllowed', LIMITS.channels, LIMITS.channelLength, enabled),
  ]);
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
    return el('tr', {}, [
      el('td', { class: 'day' }, [DAY_NAMES[index] ?? '']),
      el('td', {}, [dayToggle]),
      el('td', {}, [start, ' to ', end]),
    ]);
  });

  const preset = (label: string, make: () => Schedule) => {
    const button = el('button', { class: 'btn', type: 'button' }, [label]);
    button.disabled = !enabled;
    button.addEventListener('click', () => save(make()));
    return button;
  };
  const everyDay = (start: number, end: number) => () => Array.from({ length: 7 }, () => ({ on: true, start, end }));

  const lead = enabled
    ? 'Filtering runs only inside these hours. Flipping the main switch by hand overrides the schedule until the schedule next agrees with it.'
    : 'Turn on "Scheduled blocking" under Pro features to use a schedule.';
  return section('schedule', 'Schedule', lead, [
    el('table', { class: 'days' }, rows),
    el('div', { class: 'presets' }, [
      preset('Work hours (09:00 to 17:00)', everyDay(9 * 60, 17 * 60)),
      preset('Evenings (18:00 to 23:59)', everyDay(18 * 60, 1440)),
      preset('All day', allDaySchedule),
    ]),
  ]);
}

function originPattern(url: string): string | null {
  try {
    const parsed = new URL(url);
    const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) return null;
    return `${parsed.protocol}//${parsed.hostname}/*`;
  } catch {
    return null;
  }
}

function detectionSection(): HTMLElement {
  const audio = el('input', { type: 'url', value: settings.audioEndpoint, placeholder: 'https://example.com/detect-audio', id: 'audio-endpoint' });
  const text = el('input', { type: 'url', value: settings.textEndpoint, placeholder: 'https://example.com/detect-text', id: 'text-endpoint' });
  const message = el('div', { class: 'msg', role: 'status' });
  const saveButton = el('button', { class: 'btn primary', type: 'button' }, ['Save and grant access']);

  saveButton.addEventListener('click', () => {
    const values = { audioEndpoint: audio.value.trim(), textEndpoint: text.value.trim() };
    const origins: string[] = [];
    for (const value of Object.values(values)) {
      if (!value) continue;
      const pattern = originPattern(value);
      if (!pattern) {
        message.className = 'msg err';
        message.textContent = 'Endpoints must be https URLs (http is allowed for localhost only).';
        return;
      }
      origins.push(pattern);
    }
    // permissions.request must be called directly from the click, before any await.
    const granted = origins.length ? chrome.permissions.request({ origins }) : Promise.resolve(true);
    void granted
      .then(async (ok) => {
        if (!ok) {
          message.className = 'msg err';
          message.textContent = 'Access was not granted, so nothing was saved.';
          return;
        }
        await patch((s) => ({ ...s, ...values }));
        message.className = 'msg';
        message.textContent = 'Saved.';
      })
      .catch((error: unknown) => {
        message.className = 'msg err';
        message.textContent = `Could not save: ${error instanceof Error ? error.message : String(error)}`;
      });
  });

  return section(
    'detection',
    'Detection services',
    'The reference product sends audio clips and post text to its own servers to judge whether they are AI-made. This build ships no such service. If you run one, enter its address here. With an address set and the matching Pro feature on, 7 second audio clips (voice) or up to 600 characters of post text are sent to it. Nothing is sent otherwise.',
    [
      el('div', { class: 'field' }, [el('label', { for: 'audio-endpoint' }, ['Audio detection endpoint']), audio]),
      el('div', { class: 'field' }, [el('label', { for: 'text-endpoint' }, ['Text detection endpoint']), text]),
      el('div', { class: 'field' }, [saveButton]),
      message,
      el('p', { class: 'small muted' }, [
        'Request and response formats are described in docs/CLASSIFIER_API.md. Limits: 40 requests per day and one every 30 seconds, per service.',
      ]),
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
      statTile(`${fmt.format(stats.hoursSaved)} h`, 'Time saved (estimate)'),
    ]),
    el('div', { class: 'cols' }, [breakdown('By site', stats.byPlatform), breakdown('By type', stats.byKind, KIND_LABELS)]),
    el('div', { class: 'field' }, [reset]),
  ]);
}

function dataSection(info: DataInfo | null): HTMLElement {
  if (!info) return section('data', 'Lists and sources', 'Bundled blocklists.', [el('p', { class: 'muted' }, ['Unavailable right now.'])]);
  const numbers: [string, number][] = [
    ['Cosmetic rules', info.cosmeticRules],
    ['Sites with rules', info.cosmeticHosts],
    ['Spotify artists', info.spotifyArtists],
    ['Apple Music artists', info.appleArtists],
    ['Artist and channel names', info.artistNames],
    ['YouTube channel ids', info.ytChannelIds],
    ['YouTube channel handles', info.ytHandles],
    ['AI image sites', info.imageDomains + info.imagePaths + info.imagePatterns],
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
  applyTheme(settings);
  setSwitch(master, state.on);
  dataInfoCache ??= await send({ t: 'data-info' });

  // "Extra rules" only makes sense in a build that bundles a supplied rule list.
  const hasSuppliedRules = (dataInfoCache?.suppliedRules ?? 0) > 0;
  const free = (f: FeatureInfo) => f.tier === 'free' && (!f.extra || hasSuppliedRules);
  const scroll = window.scrollY;
  app.replaceChildren(
    planSection(),
    featureSection('free', 'What to hide', 'Each switch covers one group of sites.', free),
    featureSection('pro', 'Pro features', settings.plan === 'pro' ? 'Off by default. Switch on what you want.' : 'Switch the plan to Pro to use these.', (f) => f.tier === 'pro'),
    listsSection(),
    scheduleSection(),
    detectionSection(),
    await statsSection(),
    dataSection(dataInfoCache),
  );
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
  // Classifier budgets and per-site switches do not appear on this page.
  if (keys.every((key) => key.startsWith('classifier:') || key.startsWith('off:'))) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void render(), 60);
});

void render().then(() => {
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
});

