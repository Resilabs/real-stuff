/**
 * Parser for the subset of uBlock Origin / AdGuard cosmetic filter syntax that
 * our rule files use. Pure string work, no DOM, so the build script and the
 * tests can share it.
 *
 * Supported
 *   domains##selector            hide elements
 *   domains#?#selector           same (procedural marker is accepted)
 *   ...:style(decls)             apply declarations instead of hiding
 *   ...:remove()                 remove the element
 *   ...:remove-attr(name)        remove an attribute
 *   ...:remove-class(name)       remove a class
 *   css:has-text(needle)         needle is plain text or /regex/flags
 *   ...:upward(n | selector)     act on an ancestor of the match
 *   :matches-path(/re/) css      only on matching paths
 *   domain lists with ~negation and entity form (www.google.*)
 *
 * Not supported (lines are skipped and counted): network filters, scriptlets
 * (##+js), exception rules (#@#), HTML filters (##^) and any other procedural
 * operator.
 */

export type RuleAction = 'style' | 'remove' | 'rmattr' | 'rmclass';

export interface CompiledRule {
  /** Plain CSS selector for the browser's own engine. */
  s: string;
  /** Action; hiding when absent. */
  a?: RuleAction;
  /** Argument of the action. */
  v?: string;
  /** has-text needle: lower-cased substring, or a regex source when `tr` is set. */
  t?: string;
  tr?: 1;
  tf?: string;
  /** upward(): number of parents, or a selector for closest(). */
  u?: number | string;
  /** matches-path regex source. */
  p?: string;
  /** Source list: 0 = this project, 1 = a supplied list (covered sites), 2 = a supplied list (extra rules only). */
  src: number;
}

export interface ParsedLine {
  include: string[];
  exclude: string[];
  rule: Omit<CompiledRule, 'src'>;
}

export type SkipReason = 'comment' | 'network' | 'scriptlet' | 'exception' | 'html' | 'procedural' | 'empty-selector';

export type ParseResult = { ok: true; line: ParsedLine } | { ok: false; reason: SkipReason };

const UNSUPPORTED_OPERATORS =
  /:(?:xpath|matches-css(?:-before|-after)?|matches-attr|matches-media|matches-prop|min-text-length|others|watch-attr|shadow|if|if-not|nth-ancestor|contains|-abp-has|-abp-contains|matches-property)\(/;

/** Read a balanced "(...)" starting at `open` (the index of the opening parenthesis). */
function readParens(text: string, open: number): { inner: string; end: number } | null {
  let depth = 0;
  let quote = '';
  for (let i = open; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '\\') i++;
    else if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return { inner: text.slice(open + 1, i), end: i };
    }
  }
  return null;
}

/** If `selector` ends with `:name(...)`, split it off. */
function takeTrailing(selector: string, name: string): { rest: string; arg: string } | null {
  if (!selector.endsWith(')')) return null;
  const marker = `:${name}(`;
  let from = selector.length;
  for (;;) {
    const at = selector.lastIndexOf(marker, from - 1);
    if (at < 0) return null;
    const parens = readParens(selector, at + marker.length - 1);
    if (parens && parens.end === selector.length - 1) {
      return { rest: selector.slice(0, at), arg: parens.inner };
    }
    from = at;
    if (from <= 0) return null;
  }
}

function parseTextNeedle(arg: string): { t: string; tr?: 1; tf?: string } {
  const m = /^\/(.+)\/([a-z]*)$/.exec(arg);
  if (m && m[1]) {
    const flags = m[2] ?? '';
    return { t: m[1], tr: 1, tf: flags.includes('i') ? 'i' : '' };
  }
  let needle = arg.trim();
  if (needle.length >= 2 && (needle[0] === '"' || needle[0] === "'") && needle[needle.length - 1] === needle[0]) {
    needle = needle.slice(1, -1);
  }
  return { t: needle.toLowerCase() };
}

function parseSelector(raw: string): Omit<CompiledRule, 'src'> | SkipReason {
  let selector = raw.trim();
  const rule: Omit<CompiledRule, 'src'> = { s: '' };

  // Leading :matches-path(...)
  if (selector.startsWith(':matches-path(')) {
    const parens = readParens(selector, ':matches-path('.length - 1);
    if (!parens) return 'procedural';
    const arg = parens.inner.trim();
    const m = /^\/(.+)\/[a-z]*$/.exec(arg);
    rule.p = m && m[1] ? m[1] : arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    selector = selector.slice(parens.end + 1).trim();
  }

  // Trailing action
  const style = takeTrailing(selector, 'style');
  const remove = style ? null : takeTrailing(selector, 'remove');
  const rmattr = style || remove ? null : takeTrailing(selector, 'remove-attr');
  const rmclass = style || remove || rmattr ? null : takeTrailing(selector, 'remove-class');
  if (style) {
    rule.a = 'style';
    rule.v = style.arg.trim();
    selector = style.rest;
  } else if (remove) {
    rule.a = 'remove';
    selector = remove.rest;
  } else if (rmattr) {
    rule.a = 'rmattr';
    rule.v = rmattr.arg.trim().replace(/^["']|["']$/g, '');
    selector = rmattr.rest;
  } else if (rmclass) {
    rule.a = 'rmclass';
    rule.v = rmclass.arg.trim().replace(/^["']|["']$/g, '');
    selector = rmclass.rest;
  }

  // Trailing :upward(...)
  const upward = takeTrailing(selector, 'upward');
  if (upward) {
    const arg = upward.arg.trim();
    rule.u = /^\d+$/.test(arg) ? Number(arg) : arg;
    selector = upward.rest;
  }

  // Trailing :has-text(...)
  const hasText = takeTrailing(selector, 'has-text');
  if (hasText) {
    Object.assign(rule, parseTextNeedle(hasText.arg));
    selector = hasText.rest;
  }

  if (/:has-text\(|:upward\(|:matches-path\(|:remove\(|:style\(|:remove-attr\(|:remove-class\(/.test(selector)) {
    return 'procedural';
  }
  if (UNSUPPORTED_OPERATORS.test(selector)) return 'procedural';

  selector = selector.trim();
  if (!selector) return 'empty-selector';
  rule.s = selector;
  return rule;
}

export function parseLine(input: string): ParseResult {
  const line = input.trim();
  if (!line || line.startsWith('!') || line.startsWith('[') || line.startsWith('# ')) {
    return { ok: false, reason: 'comment' };
  }
  if (line.includes('#@#') || line.includes('#@?#')) return { ok: false, reason: 'exception' };

  let at = line.indexOf('#?#');
  let markerLength = 3;
  const plain = line.indexOf('##');
  if (at < 0 || (plain >= 0 && plain < at)) {
    at = plain;
    markerLength = 2;
  }
  if (at < 0) return { ok: false, reason: 'network' };

  const domainPart = line.slice(0, at);
  const selectorPart = line.slice(at + markerLength);
  if (/[|$^/=]/.test(domainPart) || domainPart.startsWith('@@')) return { ok: false, reason: 'network' };
  if (selectorPart.startsWith('+js(')) return { ok: false, reason: 'scriptlet' };
  if (selectorPart.startsWith('^')) return { ok: false, reason: 'html' };

  const parsed = parseSelector(selectorPart);
  if (typeof parsed === 'string') return { ok: false, reason: parsed };

  const include: string[] = [];
  const exclude: string[] = [];
  for (const part of domainPart.split(',')) {
    const d = part.trim().toLowerCase();
    if (!d) continue;
    if (d.startsWith('~')) exclude.push(d.slice(1));
    else include.push(d);
  }
  return { ok: true, line: { include, exclude, rule: parsed } };
}

/* --------------------------------- indexing -------------------------------- */

export interface RuleIndex {
  rules: CompiledRule[];
  /** hostname -> rule indexes; applies to the host and its subdomains */
  exact: Record<string, number[]>;
  /** "www.google" for "www.google.*" -> rule indexes */
  entity: Record<string, number[]>;
  /** rules with no domain restriction */
  generic: number[];
  /** rule index -> hosts (or entities ending in ".*") where the rule must not apply */
  not: Record<string, string[]>;
}

export function emptyIndex(): RuleIndex {
  return { rules: [], exact: {}, entity: {}, generic: [], not: {} };
}

export function addToIndex(index: RuleIndex, line: ParsedLine, src: number): void {
  const id = index.rules.length;
  index.rules.push({ ...line.rule, src });
  if (line.include.length === 0) index.generic.push(id);
  for (const domain of line.include) {
    if (domain.endsWith('.*')) (index.entity[domain.slice(0, -2)] ??= []).push(id);
    else (index.exact[domain] ??= []).push(id);
  }
  if (line.exclude.length) index.not[String(id)] = line.exclude;
}

function hostMatches(host: string, pattern: string): boolean {
  if (pattern.endsWith('.*')) return entityOf(host).some((e) => e === pattern.slice(0, -2) || e.endsWith('.' + pattern.slice(0, -2)));
  return host === pattern || host.endsWith('.' + pattern);
}

/** Candidate entity names for a host: "www.google.co.uk" -> ["www.google.co", "www.google"]. */
/** Second-level labels that act as public suffixes under country TLDs (co.uk, com.au ...). */
const COUNTRY_SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'or', 'ne', 'go']);

/**
 * Candidate "entities" of a host: the host with its public suffix removed.
 * Without a full public-suffix list this assumes a one-label suffix, or a
 * two-label one of the usual country form.
 */
function entityOf(host: string): string[] {
  const parts = host.split('.');
  const out: string[] = [];
  if (parts.length >= 2) out.push(parts.slice(0, -1).join('.'));
  const tld = parts[parts.length - 1] ?? '';
  const second = parts[parts.length - 2] ?? '';
  if (parts.length >= 3 && tld.length === 2 && COUNTRY_SECOND_LEVEL.has(second)) out.push(parts.slice(0, -2).join('.'));
  return out;
}

/** All rules that apply on `host`. `includeGeneric` adds the domain-less rules. */
export function rulesForHost(index: RuleIndex, rawHost: string, includeGeneric: boolean): CompiledRule[] {
  const host = rawHost.toLowerCase();
  const ids = new Set<number>();
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    for (const id of index.exact[suffix] ?? []) ids.add(id);
  }
  for (const entity of entityOf(host)) {
    const entityLabels = entity.split('.');
    for (let i = 0; i < entityLabels.length; i++) {
      for (const id of index.entity[entityLabels.slice(i).join('.')] ?? []) ids.add(id);
    }
  }
  if (includeGeneric) for (const id of index.generic) ids.add(id);

  const out: CompiledRule[] = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const excluded = index.not[String(id)];
    if (excluded && excluded.some((pattern) => hostMatches(host, pattern))) continue;
    const rule = index.rules[id];
    if (rule) out.push(rule);
  }
  return out;
}
