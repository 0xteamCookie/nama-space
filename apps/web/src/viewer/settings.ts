export interface ViewerSettings {
  /** Mouse look multiplier, 1 is the default feel. */
  sensitivity: number;
  fov: number;
  invertY: boolean;
  headBob: boolean;
  showStats: boolean;
  showMinimap: boolean;
}

export const DEFAULT_SETTINGS: ViewerSettings = {
  sensitivity: 1,
  fov: 72,
  invertY: false,
  headBob: true,
  showStats: false,
  showMinimap: true,
};

const KEY = 'namma-space:viewer-settings';

export function loadSettings(): ViewerSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<ViewerSettings>) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: ViewerSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private mode or storage full: settings just will not persist.
  }
}
