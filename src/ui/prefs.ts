/** Device preferences. They describe the machine and the person at it, not the character, so they live outside the Character. */
export interface Prefs { still: boolean; low: boolean; captions: boolean }
const KEY = 'vesperhold:prefs';

export function loadPrefs(): Prefs {
  const d: Prefs = { still: matchMedia('(prefers-reduced-motion: reduce)').matches, low: false, captions: true };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof Prefs, unknown>>;
    for (const k of ['still', 'low', 'captions'] as const) if (typeof raw[k] === 'boolean') d[k] = raw[k];
  } catch { /* unreadable preferences fall back to defaults */ }
  return d;
}
export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch { /* storage is blocked; the choice lasts for this visit */ }
}
