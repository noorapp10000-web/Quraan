import { DEFAULT_SETTINGS, type ReelSettings } from "@/lib/reel-types";

const KEY = "mishkat.reel.state.v1";

export type PersistedState = {
  settings: ReelSettings;
  chapterId: number;
  reciterId: number;
  audioSource: "qul" | "quran.com";
  qulReciterId: number;
  translationId: number;
  fromAyah: number;
  toAyah: number;
};

export const PERSIST_DEFAULTS: PersistedState = {
  settings: DEFAULT_SETTINGS,
  chapterId: 1,
  reciterId: 7,
  audioSource: "qul",
  qulReciterId: 4,
  translationId: 20,
  fromAyah: 1,
  toAyah: 1,
};

export function loadPersistedState(): PersistedState {
  if (typeof window === "undefined") return PERSIST_DEFAULTS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return PERSIST_DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    return {
      ...PERSIST_DEFAULTS,
      ...parsed,
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    };
  } catch {
    return PERSIST_DEFAULTS;
  }
}

export function savePersistedState(state: PersistedState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore quota / privacy-mode errors */
  }
}
