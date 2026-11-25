import { compileCustomKeywords, judgeText, matchesAiTerms, type TextRules, type TextVerdict } from '../detect/keywords';
import type { FeatureKey } from '../shared/features';
import { hasFeature, searchQueryOf } from '../shared/gate';
import type { SiteClass } from '../shared/hosts';
import type { LookupKind } from '../shared/messages';
import type { Settings, UserLists } from '../shared/settings';
import { post, send } from './bus';
import { fingerprint, isOurUi, queryAll, rawText } from './dom';
import { Hider, type ContentKind, type HideReason } from './hider';
import { Scanner } from './scanner';

const LOOKUP_FLUSH_MS = 15;

/**
 * Everything a site module needs for one page: settings, text judging,
 * list lookups, hiding and scanning. One instance lives for as long as
 * filtering is active on the page and is torn down when it stops.
 */
export class PageContext {
  readonly hider: Hider;
  readonly scanner = new Scanner();
  readonly pro: boolean;

  private textRules: TextRules;
  private readonly custom: RegExp | null;
  private cleanups: (() => void)[] = [];
  private lookupCache = new Map<string, boolean>();
  private lookupPending = new Map<LookupKind, Set<string>>();
  private lookupTimer: ReturnType<typeof setTimeout> | null = null;
  private seen = new WeakMap<Element, string>();
  /** Targets hidden by filter(), so a later "show" verdict never reveals something another layer hid. */
  private filtered = new WeakSet<Element>();
  private hiddenCount = 0;
  private alive = true;

  constructor(
    readonly site: SiteClass,
    readonly settings: Settings,
    readonly lists: UserLists,
    readonly host: string,
  ) {
    this.pro = settings.plan === 'pro';
    this.custom = hasFeature(settings, 'customLists') ? compileCustomKeywords(lists.keywords) : null;
    this.textRules = this.computeTextRules();
    this.hider = new Hider((n, kind) => this.tally(n, kind));
    this.scanner.onNavigate(() => {
      this.textRules = this.computeTextRules();
    });
  }

  /** Number of things hidden on this page so far. */
  get hidden(): number {
    return this.hiddenCount;
  }

  /** Record `n` blocked items that are not tied to a hidden element (for example a warning overlay). */
  tally(n: number, kind: ContentKind): void {
    this.hiddenCount += n;
    post({ t: 'count', n, platform: this.site.platform, kind, host: this.host });
  }

  has(feature: FeatureKey): boolean {
    return hasFeature(this.settings, feature);
  }

  /** The user's current search terms, if the URL carries any. */
  get searchQuery(): string {
    return searchQueryOf(location.href);
  }

  /** True when the user is themselves searching for AI, in which case keyword hiding stands down. */
  get searchingForAi(): boolean {
    return this.textRules.skipBuiltIn;
  }

  private computeTextRules(): TextRules {
    const query = searchQueryOf(location.href);
    return {
      custom: this.custom,
      skipBuiltIn: query !== '' && matchesAiTerms(query),
      skipCustom: query !== '' && this.custom !== null && this.custom.test(query),
    };
  }

  /** Judge free text against the built-in terms and the user's keywords. */
  judge(text: string): TextVerdict {
    return judgeText(text, this.textRules);
  }

  /* -------------------------------- lookups -------------------------------- */

  /**
   * Ask whether `value` is on a bundled list. Returns the cached answer, or
   * undefined while the answer is being fetched; a rescan is requested as soon
   * as it arrives, so callers simply try again on the next pass.
   */
  check(kind: LookupKind, value: string): boolean | undefined {
    if (!value) return false;
    const key = `${kind}\n${value}`;
    const cached = this.lookupCache.get(key);
    if (cached !== undefined) return cached;
    let set = this.lookupPending.get(kind);
    if (!set) this.lookupPending.set(kind, (set = new Set()));
    set.add(value);
    if (!this.lookupTimer) this.lookupTimer = setTimeout(() => void this.flushLookups(), LOOKUP_FLUSH_MS);
    return undefined;
  }

  private async flushLookups(): Promise<void> {
    this.lookupTimer = null;
    const batches = [...this.lookupPending.entries()];
    this.lookupPending = new Map();
    let learned = false;
    for (const [kind, set] of batches) {
      const values = [...set];
      const reply = await send({ t: 'lookup', kind, values });
      values.forEach((value, i) => {
        // An unreachable worker counts as "not listed" so pages never stall.
        this.lookupCache.set(`${kind}\n${value}`, reply ? reply.hits[i] === true : false);
      });
      learned = true;
    }
    if (learned && this.alive) this.scanner.request();
  }

  /* --------------------------------- feeds --------------------------------- */

  /**
   * Evaluate list-like items once per content version. `decide` returns a
   * reason to hide the item, null to show it, or undefined when it cannot
   * tell yet (a lookup is pending) and wants to be asked again.
   */
  filter(spec: FeedSpec): void {
    const items = typeof spec.items === 'string' ? queryAll(document, spec.items) : spec.items();
    for (const item of items) {
      if (isOurUi(item)) continue;
      const text = spec.text ? spec.text(item) : rawText(item);
      const print = fingerprint(text, spec.key ? spec.key(item) : '');
      if (this.seen.get(item) === print) continue;
      const target = spec.target ? spec.target(item) : item;
      const verdict = spec.decide(item, text);
      if (verdict === undefined) continue;
      this.seen.set(item, print);
      if (verdict) {
        this.hider.hide(target, verdict, spec.kind);
        this.filtered.add(target);
      } else if (this.filtered.has(target)) {
        this.filtered.delete(target);
        this.hider.forget(target);
      }
    }
  }

  /** Forget what was evaluated so the next scan judges everything again. */
  resetSeen(): void {
    this.seen = new WeakMap();
  }

  /* -------------------------------- lifecycle ------------------------------- */

  onCleanup(fn: () => void): void {
    this.cleanups.push(fn);
  }

  start(): void {
    this.hider.install();
    this.scanner.start();
  }

  dispose(): void {
    this.alive = false;
    this.scanner.stop();
    if (this.lookupTimer) clearTimeout(this.lookupTimer);
    for (const fn of this.cleanups.splice(0)) {
      try {
        fn();
      } catch {
        /* ignore */
      }
    }
    this.hider.uninstall();
  }
}

export interface FeedSpec {
  /** Selector for the items, or a function returning them. */
  items: string | (() => Element[]);
  kind: ContentKind;
  /** Text used for judging and change detection. Defaults to textContent. */
  text?: (item: Element) => string;
  /** Extra identity mixed into the change fingerprint (for example a link target). */
  key?: (item: Element) => string;
  /** Element to hide when it is not the item itself. */
  target?: (item: Element) => Element;
  decide: (item: Element, text: string) => HideReason | null | undefined;
}

export type SiteModule = (ctx: PageContext) => void;
