const KEY = "warclock-prefs";
export const INTERVALS = [15, 30, 60];
export const THRESHOLDS = [60, 30, 15, 5];

export function readPreferences() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch {}
  return {
    savedWatches: new Set(Array.isArray(saved.watches) ? saved.watches.map(String) : []),
    interval: INTERVALS.includes(saved.interval) ? saved.interval : 15,
    threshold: THRESHOLDS.includes(saved.threshold) ? saved.threshold : 15,
    compact: saved.compact === true,
  };
}

export function savePreferences({ savedWatches, interval, threshold, compact }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ watches: [...savedWatches], interval, threshold, compact }));
  } catch {
    // Tracking remains usable if browser storage is blocked.
  }
}
