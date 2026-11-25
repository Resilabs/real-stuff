import { whenBodyReady } from './dom';

type Task = () => void;

const DEBOUNCE_MS = 120;
const MAX_WAIT_MS = 600;
const URL_POLL_MS = 500;

/**
 * Runs the page's scan tasks whenever the DOM changes, batched so a burst of
 * mutations costs one pass. Also notices client-side navigations, which
 * single-page apps perform without reloading the content script.
 */
export class Scanner {
  private tasks: Task[] = [];
  private navHandlers: Task[] = [];
  private observer: MutationObserver | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstQueuedAt = 0;
  private urlTimer: ReturnType<typeof setInterval> | null = null;
  private lastUrl = location.href;
  private running = false;
  private readonly onNav = () => this.checkUrl();
  /** Called after every pass with how long it took, in milliseconds. */
  onScan: ((ms: number) => void) | null = null;

  add(task: Task): void {
    this.tasks.push(task);
  }

  onNavigate(handler: Task): void {
    this.navHandlers.push(handler);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    whenBodyReady(() => {
      if (!this.running) return;
      this.observer = new MutationObserver(() => this.request());
      this.observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      this.runNow();
    });
    // The page's own history calls are invisible to an isolated-world script,
    // so watch the URL itself instead of patching pushState.
    this.urlTimer = setInterval(this.onNav, URL_POLL_MS);
    window.addEventListener('popstate', this.onNav);
    window.addEventListener('hashchange', this.onNav);
    document.addEventListener('yt-navigate-finish', this.onNav);
    document.addEventListener('DOMContentLoaded', () => this.request(), { once: true });
    window.addEventListener('load', () => this.request(), { once: true });
  }

  stop(): void {
    this.running = false;
    this.observer?.disconnect();
    this.observer = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.urlTimer) clearInterval(this.urlTimer);
    this.urlTimer = null;
    window.removeEventListener('popstate', this.onNav);
    window.removeEventListener('hashchange', this.onNav);
    document.removeEventListener('yt-navigate-finish', this.onNav);
  }

  /** Ask for a scan soon. Safe to call as often as you like. */
  request(): void {
    if (!this.running) return;
    const now = Date.now();
    if (this.timer) {
      if (now - this.firstQueuedAt >= MAX_WAIT_MS) {
        clearTimeout(this.timer);
        this.timer = null;
        this.runNow();
        return;
      }
      clearTimeout(this.timer);
    } else {
      this.firstQueuedAt = now;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.runNow();
    }, DEBOUNCE_MS);
  }

  runNow(): void {
    if (!this.running || !document.body) return;
    const started = performance.now();
    for (const task of this.tasks) {
      try {
        task();
      } catch (error) {
        // One broken site module must not stop the others.
        console.debug('[rs] scan task failed', error);
      }
    }
    this.onScan?.(performance.now() - started);
  }

  private checkUrl(): void {
    if (location.href === this.lastUrl) return;
    this.lastUrl = location.href;
    for (const handler of this.navHandlers) {
      try {
        handler();
      } catch (error) {
        console.debug('[rs] navigation handler failed', error);
      }
    }
    this.request();
  }
}
