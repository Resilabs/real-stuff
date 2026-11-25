import type { Request, ResponseFor } from '../shared/messages';

/** True while the extension that injected this script is still installed and enabled. */
export function extensionAlive(): boolean {
  try {
    return typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
  } catch {
    return false;
  }
}

/**
 * Send a request to the background worker. Resolves to null when the worker
 * cannot be reached (extension reloaded, page outliving its content script),
 * so callers never have to catch.
 */
export async function send<R extends Request>(request: R): Promise<ResponseFor<R> | null> {
  if (!extensionAlive()) return null;
  try {
    const reply = await chrome.runtime.sendMessage(request);
    return (reply ?? null) as ResponseFor<R> | null;
  } catch {
    return null;
  }
}

/** Fire-and-forget variant. */
export function post(request: Request): void {
  void send(request);
}
