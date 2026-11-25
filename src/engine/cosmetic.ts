import type { CompiledRule } from '../shared/cosmetic-syntax';
import { send } from './bus';
import { queryAll, rawText } from './dom';
import { ensureStyle, removeStyle, type ContentKind, type Hider } from './hider';
import type { Scanner } from './scanner';

const STYLE_ID = 'rs-cosmetic-style';
const COUNT_INTERVAL_MS = 1000;

function selectorIsValid(selector: string): boolean {
  try {
    document.createDocumentFragment().querySelector(selector);
    return true;
  } catch {
    return false;
  }
}

function pathAllows(rule: CompiledRule): boolean {
  if (!rule.p) return true;
  try {
    return new RegExp(rule.p).test(location.pathname + location.search);
  } catch {
    return false;
  }
}

function isPureCss(rule: CompiledRule): boolean {
  return rule.t === undefined && rule.u === undefined && (rule.a === undefined || rule.a === 'style');
}

function textMatches(rule: CompiledRule, element: Element): boolean {
  if (rule.t === undefined) return true;
  const text = rawText(element);
  if (rule.tr) {
    try {
      return new RegExp(rule.t, rule.tf ?? '').test(text);
    } catch {
      return false;
    }
  }
  return text.toLowerCase().includes(rule.t);
}

function climb(rule: CompiledRule, element: Element): Element | null {
  if (rule.u === undefined) return element;
  if (typeof rule.u === 'number') {
    let cur: Element | null = element;
    for (let i = 0; i < rule.u && cur; i++) cur = cur.parentElement;
    return cur;
  }
  try {
    return element.parentElement?.closest(rule.u) ?? null;
  } catch {
    return null;
  }
}

/**
 * Applies cosmetic rules: plain selectors become one stylesheet (so the
 * browser hides matches before we ever scan), the rest run on each scan.
 */
export class CosmeticLayer {
  private rules: CompiledRule[] = [];
  private cssSelectors: string[] = [];
  private scripted: CompiledRule[] = [];
  private lastCount = 0;
  private active = false;

  constructor(
    private readonly hider: Hider,
    private readonly scanner: Scanner,
    private readonly kind: ContentKind,
  ) {}

  /** Rules that do not come from the worker, such as the user's own. */
  addLocal(rules: CompiledRule[]): void {
    this.rules.push(...rules);
  }

  async load(host: string): Promise<void> {
    const reply = await send({ t: 'cosmetic', host });
    if (reply) this.rules.push(...reply.rules);
  }

  /** Every rule in force on this page with its current number of matches. */
  report(): { selector: string; matches: number }[] {
    return this.rules.map((rule) => {
      let label = rule.s;
      if (rule.t !== undefined) label += rule.tr ? `:has-text(/${rule.t}/${rule.tf ?? ''})` : `:has-text(${rule.t})`;
      if (rule.u !== undefined) label += `:upward(${rule.u})`;
      if (rule.a) label += `:${rule.a}(${rule.v ?? ''})`;
      if (rule.src === 9) label += ' [my rule]';
      if (!pathAllows(rule)) return { selector: label + ' [other path]', matches: 0 };
      const matches = queryAll<Element>(document, rule.s).filter((node) => textMatches(rule, node)).length;
      return { selector: label, matches };
    });
  }

  /** Elements the stylesheet is hiding at this moment. */
  cssMatchCount(): number {
    let n = 0;
    for (const selector of this.cssSelectors) n += queryAll<Element>(document, selector).length;
    return n;
  }

  start(): void {
    this.active = true;
    this.rebuild();
    this.scanner.add(() => this.scan());
    this.scanner.onNavigate(() => this.rebuild());
  }

  private rebuild(): void {
    if (!this.active) return;
    const css: string[] = [];
    this.cssSelectors = [];
    this.scripted = [];
    for (const rule of this.rules) {
      if (!pathAllows(rule)) continue;
      if (!selectorIsValid(rule.s)) continue;
      if (isPureCss(rule)) {
        if (rule.a === 'style' && rule.v) {
          css.push(`${rule.s}{${rule.v}}`);
        } else {
          css.push(`${rule.s}{display:none!important}`);
          this.cssSelectors.push(rule.s);
        }
      } else {
        this.scripted.push(rule);
      }
    }
    if (css.length) ensureStyle(STYLE_ID, css.join('\n'));
    else removeStyle(STYLE_ID);
  }

  private scan(): void {
    if (!this.active) return;
    for (const rule of this.scripted) {
      for (const match of queryAll<Element>(document, rule.s)) {
        if (!textMatches(rule, match)) continue;
        const target = climb(rule, match);
        if (!target) continue;
        switch (rule.a) {
          case 'remove':
            this.hider.note(target, this.kind);
            target.remove();
            break;
          case 'rmattr':
            if (rule.v && target.hasAttribute(rule.v)) target.removeAttribute(rule.v);
            break;
          case 'rmclass':
            if (rule.v) target.classList.remove(rule.v);
            break;
          case 'style':
            if (rule.v) (target as HTMLElement).style.cssText += ';' + rule.v;
            break;
          default:
            this.hider.hide(target, 'rule', this.kind);
        }
      }
    }
    // Count what the stylesheet is hiding, but not on every mutation burst.
    const now = Date.now();
    if (this.cssSelectors.length && now - this.lastCount >= COUNT_INTERVAL_MS) {
      this.lastCount = now;
      for (const selector of this.cssSelectors) {
        for (const match of queryAll<Element>(document, selector)) this.hider.note(match, this.kind);
      }
    }
  }

  stop(): void {
    this.active = false;
    removeStyle(STYLE_ID);
  }
}
