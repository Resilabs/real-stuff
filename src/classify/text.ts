import { send } from '../engine/bus';
import type { PageContext } from '../engine/context';
import { belowViewport } from '../engine/dom';
import { showPlaceholder } from '../engine/overlay';

/**
 * Optional "reads as AI-written" check for long posts (paid tier in the
 * reference product; LinkedIn and Facebook). A sample of the post text is sent
 * to the classifier endpoint the user configured. Nothing here runs unless the
 * "textDetection" feature is on and an endpoint is set.
 */

export const TEXT_CHECK = {
  /** Only posts at least this long are worth judging. */
  minPostChars: 800,
  /** Leading words dropped from the sample: usually the author's name and headline. */
  skipWords: 5,
  sampleChars: 600,
  minSampleChars: 50,
  minConfidence: 0.94,
  /** Check every Nth eligible post. */
  every: 2,
} as const;

/** The classifier is only meaningful for Latin-script text. */
export function mostlyLatin(text: string): boolean {
  const letters = text.match(/\p{L}/gu);
  if (!letters || letters.length === 0) return false;
  const latin = text.match(/\p{Script=Latin}/gu);
  return (latin ? latin.length : 0) / letters.length >= 0.9;
}

/** The part of a post that is sent for classification, or '' when it is too short to judge. */
export function sampleOf(fullText: string): string {
  const words = fullText.replace(/\s+/g, ' ').trim().split(' ');
  const body = words.length > TEXT_CHECK.skipWords ? words.slice(TEXT_CHECK.skipWords).join(' ') : words.join(' ');
  const sample = body.slice(0, TEXT_CHECK.sampleChars);
  return sample.length >= TEXT_CHECK.minSampleChars ? sample : '';
}

export interface TextSamplerOptions {
  posts: () => HTMLElement[];
  /** Body text of a post, without interface chrome. */
  textOf: (post: HTMLElement) => string;
}

export class TextSampler {
  private processed = new WeakSet<Element>();
  private counter = 0;
  private busy = false;
  private restores: (() => void)[] = [];

  constructor(
    private readonly ctx: PageContext,
    private readonly options: TextSamplerOptions,
  ) {
    ctx.onCleanup(() => this.restores.splice(0).forEach((restore) => restore()));
  }

  get enabled(): boolean {
    return this.ctx.has('textDetection') && this.ctx.settings.textEndpoint !== '';
  }

  /** Call on every scan. Handles at most one post per call. */
  scan(): void {
    if (!this.enabled || this.busy) return;
    const post = this.options.posts().find((candidate) => {
      if (this.processed.has(candidate) || this.ctx.hider.isHidden(candidate)) return false;
      if (candidate.closest('[role="dialog"]')) return false;
      // Only posts the reader has not reached yet, so nothing vanishes mid-read.
      if (!belowViewport(candidate)) return false;
      return this.options.textOf(candidate).length >= TEXT_CHECK.minPostChars;
    });
    if (!post) return;
    this.processed.add(post);
    this.counter++;
    if (this.counter % TEXT_CHECK.every !== 0) return;

    const text = this.options.textOf(post);
    const sample = sampleOf(text);
    if (!sample || !mostlyLatin(sample)) return;

    this.busy = true;
    void send({ t: 'classify-text', text: sample })
      .then((verdict) => {
        if (!verdict || !verdict.ok || verdict.prediction !== 'ai') return;
        if ((verdict.confidence ?? 0) < TEXT_CHECK.minConfidence || !post.isConnected) return;
        this.ctx.tally(1, 'post');
        this.restores.push(showPlaceholder(post, 'Hidden: this post reads as AI-written.'));
      })
      .finally(() => {
        this.busy = false;
      });
  }
}
