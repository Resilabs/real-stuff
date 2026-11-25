import { effectiveEnabled, hasFeature, type ScheduleOverride } from '../shared/gate';
import { STORAGE_KEYS, loadSettings, saveSettings, type Settings } from '../shared/settings';

export { el } from '../engine/dom';
export { send } from '../engine/bus';

export const fmt = new Intl.NumberFormat();

export function applyTheme(settings: Settings): void {
  document.documentElement.dataset.theme = hasFeature(settings, 'darkMode') ? 'dark' : 'light';
}

export function setSwitch(button: HTMLButtonElement, on: boolean, disabled = false): void {
  button.setAttribute('aria-checked', String(on));
  button.disabled = disabled;
}

export async function loadOverride(): Promise<ScheduleOverride | null> {
  const got = await chrome.storage.local.get(STORAGE_KEYS.scheduleOverride);
  const value = got[STORAGE_KEYS.scheduleOverride] as ScheduleOverride | undefined;
  return value && typeof value.state === 'boolean' ? value : null;
}

/** Is filtering on right now, after the schedule and any manual override? */
export async function masterState(): Promise<{ settings: Settings; override: ScheduleOverride | null; on: boolean }> {
  const [settings, override] = await Promise.all([loadSettings(), loadOverride()]);
  return { settings, override, on: effectiveEnabled(settings, override, new Date()) };
}

/**
 * Flip the master switch. With a schedule running, a manual flip is recorded
 * as an override that holds until the schedule next reaches the same state;
 * without one it simply changes the saved setting.
 */
export async function setMaster(on: boolean): Promise<void> {
  const settings = await loadSettings();
  if (hasFeature(settings, 'schedule')) {
    const override: ScheduleOverride = { state: on, setAt: Date.now() };
    await chrome.storage.local.set({ [STORAGE_KEYS.scheduleOverride]: override });
    if (on && !settings.enabled) await saveSettings({ ...settings, enabled: true });
    return;
  }
  await chrome.storage.local.remove(STORAGE_KEYS.scheduleOverride);
  await saveSettings({ ...settings, enabled: on });
}

export function minutesToTime(minutes: number): string {
  const m = Math.min(1439, Math.max(0, minutes));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function timeToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes < 1440 ? minutes : null;
}
