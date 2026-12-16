export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** What this browser remembers about the Mascot. */
export interface MascotPrefs {
  corner: Corner;
  hidden: boolean;
  /** Not set: follow the system's reduced-motion setting. */
  paused?: boolean;
}

// Its own key: the folder plugin keeps its View Preferences in memory and writes them back whole.
const PREFS_KEY = 'n8n-fm:mascot:v1';

export function loadPrefs(): MascotPrefs {
  let saved: Partial<MascotPrefs> = {};
  try {
    saved = (JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<MascotPrefs> | null) ?? {};
  } catch {
    // Unreadable or disabled storage: start fresh
  }
  return {
    corner: ['tl', 'tr', 'bl', 'br'].includes(saved.corner ?? '') ? saved.corner! : 'br',
    hidden: saved.hidden === true,
    paused: typeof saved.paused === 'boolean' ? saved.paused : undefined,
  };
}

export function savePrefs(next: MascotPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota or disabled localStorage errors
  }
}
