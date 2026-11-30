import {
  compileAllowPhrases,
  compileCustomKeywords,
  judgeText,
  matchesAiTerms,
  type TextRules,
  type TextVerdict,
} from '../detect/keywords';
import type { FeatureKey } from '../shared/features';
import { hasFeature, searchQueryOf } from '../shared/gate';
import type { SiteClass } from '../shared/hosts';
import type { LookupKind } from '../shared/messages';
import { CLASSIFIER_SITES, REVIEW, reviewSample } from '../shared/pro';
import type { Settings, UserLists } from '../shared/settings';
import { post, send } from './bus';
import { belowViewport, fingerprint, isOurUi, queryAll, rawText } from './dom';
import { Hider, type ContentKind, type HideReason } from './hider';
import { showHiddenBar } from './overlay';
import { Scanner } from './scanner';

const LOOKUP_FLUSH_MS = 15;

/** Warnings already reported during this page's life. Like the hider's record, it outlives a context. */
const reportedWarnings = new Map<string, number>();

/** Forget what was reported, as a fresh page load would. For tests. */
export function resetPageMemory(): void {
  reportedWarnings.clear();
}
const REVIEW_FLUSH_MS = 300;

/** A post waiting for the classifier's opinion. */
interface ReviewEntry {
  item: Element;
  target: Element;
  /** Content fingerprint when it was queued, so a verdict is never applied to different content. */
  print: string;
  kind: ContentKind;
  sample: string;
}

export interface ContextOptions {
  /** Pro: the classifier check is switched on and paid for. */
  classifier?: boolean;
}

/**
 * Everything a site module needs for one page: settings, text judging,
 * list lookups, hiding and scanning. One instance lives for as long as
 * filtering is active on the page and is torn down when it stops.
 */
export class PageContext {
  readonly hider: Hider;
  readonly scanner = new Scanner();

  private textRules: TextRules;
  private readonly custom: RegExp | null;
  private readonly allow: RegExp | null;
  private rulesFor = '';
  /** "reason/kind" -> how many, for the page report. */
  private hides = new Map<string, number>();
  private scans = 0;
  private scanMsTotal = 0;
  private scanMsMax = 0;
  private cleanups: (() => void)[] = [];
  private lookupCache = new Map<string, boolean>();
  private lookupPending = new Map<LookupKind, Set<string>>();
  private lookupTimer: ReturnType<typeof setTimeout> | null = null;
  private seen = new WeakMap<Element, string>();
  /** Targets hidden by filter(), so a later "show" verdict never reveals something another layer hid. */
  private filtered = new WeakSet<Element>();
  private hiddenCount = 0;
  /** Warnings shown by this context, by page address and kind. */
  private warnings = new Map<string, number>();
  private alive = true;
  /** Pro: whether posts on this page are sent to the classifier. */
  private readonly reviewing: boolean;
  private reviewQueue: ReviewEntry[] = [];
  private reviewTimer: ReturnType<typeof setTimeout> | null = null;
  /** Posts hidden on the classifier's word, with the content they were judged on. */
  private flagged = new WeakMap<Element, { print: string; bar: HTMLElement }>();
  /** Posts the reader asked to see again. */
  private revealed = new WeakSet<Element>();
  private reviewStats = { asked: 0, flagged: 0, late: 0 };

  constructor(
    readonly site: SiteClass,
    readonly settings: Settings,
    readonly lists: UserLists,
    readonly host: string,
    options: ContextOptions = {},
  ) {
    this.reviewing = options.classifier === true && CLASSIFIER_SITES.includes(site.site);
    this.custom = hasFeature(settings, 'customLists') ? compileCustomKeywords(lists.keywords) : null;
    this.allow = compileAllowPhrases(lists.allowPhrases);
    this.textRules = this.computeTextRules();
    this.hider = new Hider((n, kind, reason, fresh) => this.tally(n, kind, reason, fresh));
    this.scanner.onScan = (ms) => {
      this.scans++;
      this.scanMsTotal += ms;
      if (ms > this.scanMsMax) this.scanMsMax = ms;
    };
  }

  /** Number of things hidden on this page so far. */
  get hidden(): number {
    return this.hiddenCount;
  }

  /**
   * Record `n` blocked items. Warnings shown over a player pass no reason.
   * `fresh` is false for items that were already counted earlier in this
   * page's life: they show on the badge but are not added to statistics again.
   */
  tally(n: number, kind: ContentKind, reason = 'warning', fresh = true): void {
    this.hiddenCount += n;
    const key = `${reason}/${kind}`;
    this.hides.set(key, (this.hides.get(key) ?? 0) + n);
    if (reason === 'warning') fresh = this.newWarning(kind, n);
    post({ t: 'count', n, platform: this.site.platform, kind, host: this.host, ...(fresh ? {} : { again: true }) });
  }

  /**
   * A warning is tied to the page it is shown on, not to an element. It counts
   * once per address: showing it again after filtering was switched off and on
   * is not a new one.
   */
  private newWarning(kind: ContentKind, n: number): boolean {
    const key = `${location.pathname}${location.search}|${kind}`;
    const shown = (this.warnings.get(key) ?? 0) + n;
    this.warnings.set(key, shown);
    if (shown <= (reportedWarnings.get(key) ?? 0)) return false;
    reportedWarnings.set(key, shown);
    return true;
  }

  /** Set the page count after an in-app navigation, without adding to statistics. */
  setCount(n: number): void {
    this.hiddenCount = n;
  }

  /** What this context did, for the page report in the popup. */
  report(): {
    hides: Record<string, number>;
    scans: number;
    scanMsTotal: number;
    scanMsMax: number;
    classifier: { on: boolean; asked: number; flagged: number; late: number };
  } {
    return {
      hides: Object.fromEntries(this.hides),
      scans: this.scans,
      scanMsTotal: Math.round(this.scanMsTotal * 10) / 10,
      scanMsMax: Math.round(this.scanMsMax * 10) / 10,
      classifier: { on: this.reviewing, ...this.reviewStats },
    };
  }

  has(feature: FeatureKey): boolean {
    return hasFeature(this.settings, feature);
  }

  /** The user's current search terms, if the URL carries any. */
  get searchQuery(): string {
    return searchQueryOf(location.href);
  }

  /** True when the user searched for AI or opened a page about it, in which case keyword hiding stands down. */
  get searchingForAi(): boolean {
    return this.currentRules().skipBuiltIn;
  }

  /**
   * The subject of the page: the part of its title before the site name.
   * Someone who opens a page about AI has chosen it, so keyword hiding stands
   * down there, as it does for a search.
   */
  private pageSubject(): string {
    return (document.title || '').split(/\s[|\u00b7:-]\s/)[0]?.trim() ?? '';
  }

  private computeTextRules(): TextRules {
    const query = searchQueryOf(location.href);
    const subject = this.pageSubject();
    this.rulesFor = `${location.href}\n${document.title}`;
    return {
      custom: this.custom,
      allow: this.allow,
      mode: this.settings.keywordMode,
      // What the user typed or opened is read generously: any AI term counts.
      skipBuiltIn: (query !== '' && matchesAiTerms(query, 'strict')) || (subject !== '' && matchesAiTerms(subject, 'strict')),
      skipCustom: query !== '' && this.custom !== null && this.custom.test(query),
    };
  }

  private currentRules(): TextRules {
    // Single-page apps change the address and the title without reloading.
    if (this.rulesFor !== `${location.href}\n${document.title}`) this.textRules = this.computeTextRules();
    return this.textRules;
  }

  /** Judge free text against the built-in terms and the user's keywords. */
  judge(text: string): TextVerdict {
    return judgeText(text, this.currentRules());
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

  /** Whether lookups of this kind should also consult the stricter lists. */
  private wide(kind: LookupKind): boolean {
    return kind === 'image-url' ? this.has('strictImages') : this.has('assistedArtists');
  }

  private async flushLookups(): Promise<void> {
    this.lookupTimer = null;
    const batches = [...this.lookupPending.entries()];
    this.lookupPending = new Map();
    let learned = false;
    for (const [kind, set] of batches) {
      const values = [...set];
      const reply = await send({ t: 'lookup', kind, values, wide: this.wide(kind) });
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
      // Feeds reuse elements: when the content under a classifier verdict changes, the verdict goes.
      const flag = this.flagged.get(target);
      if (flag && flag.print !== print) this.unflag(target);
      const verdict = spec.decide(item, text);
      if (verdict === undefined) continue;
      this.seen.set(item, print);
      if (verdict) {
        this.hider.hide(target, verdict, spec.kind);
        this.filtered.add(target);
        continue;
      }
      if (this.filtered.has(target)) {
        this.filtered.delete(target);
        this.hider.forget(target);
      }
      if (spec.review) this.queueReview(item, target, print, spec.kind, spec.review);
    }
  }

  /* ------------------------------ second opinion ----------------------------- */

  /**
   * Pro: queue a post that the free checks let through for the classifier.
   * Only posts the reader has not reached yet are asked about, so nothing
   * vanishes in the middle of being read.
   */
  private queueReview(item: Element, target: Element, print: string, kind: ContentKind, body: (item: Element) => string): void {
    if (!this.reviewing || this.reviewStats.asked >= REVIEW.perPage) return;
    if (this.revealed.has(target) || this.flagged.has(target) || !belowViewport(target)) return;
    const sample = reviewSample(body(item));
    if (!sample) return;
    this.reviewStats.asked++;
    this.reviewQueue.push({ item, target, print, kind, sample });
    if (!this.reviewTimer) this.reviewTimer = setTimeout(() => void this.flushReview(), REVIEW_FLUSH_MS);
  }

  private async flushReview(): Promise<void> {
    this.reviewTimer = null;
    const batch = this.reviewQueue.splice(0, REVIEW.batch);
    if (batch.length === 0) return;
    const reply = await send({ t: 'classify', texts: batch.map((entry) => entry.sample) });
    if (!this.alive) return;
    batch.forEach((entry, i) => {
      const score = reply?.scores[i];
      if (typeof score !== 'number' || score < REVIEW.hideAt) return;
      // The post changed, left the page or was hidden by something else while the answer was on its way.
      if (!entry.target.isConnected || this.seen.get(entry.item) !== entry.print || this.hider.isHidden(entry.target)) return;
      if (!belowViewport(entry.target)) {
        this.reviewStats.late++;
        return;
      }
      this.hider.hide(entry.target, 'classifier', entry.kind);
      // A classifier can be wrong about a person's own writing, so the post is always one click away.
      const bar = showHiddenBar(entry.target, 'Hidden: a classifier rates this as AI-written.', () => {
        this.revealed.add(entry.target);
        this.flagged.delete(entry.target);
        this.hider.forget(entry.target);
      });
      this.flagged.set(entry.target, { print: entry.print, bar });
      this.reviewStats.flagged++;
    });
    if (this.reviewQueue.length > 0 && !this.reviewTimer) {
      this.reviewTimer = setTimeout(() => void this.flushReview(), REVIEW_FLUSH_MS);
    }
  }

  private unflag(target: Element): void {
    const flag = this.flagged.get(target);
    if (!flag) return;
    flag.bar.remove();
    this.flagged.delete(target);
    this.hider.forget(target);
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
    if (this.reviewTimer) clearTimeout(this.reviewTimer);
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
  /**
   * Pro: the words of the item itself, without names, buttons and counters.
   * When given, items that nothing else hid are sent to the classifier.
   */
  review?: (item: Element) => string;
  decide: (item: Element, text: string) => HideReason | null | undefined;
}

export type SiteModule = (ctx: PageContext) => void;
