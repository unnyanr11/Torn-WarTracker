const KEY = "warclock-prefs-v2";
export const INTERVALS = [15, 30, 60];
export const THRESHOLDS = [60, 30, 15, 5];

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; }
  catch { return {}; }
}

export function readPreferences() {
  const saved = read();
  return {
    interval: INTERVALS.includes(saved.interval) ? saved.interval : 15,
    threshold: THRESHOLDS.includes(saved.threshold) ? saved.threshold : 15,
    compact: saved.compact === true,
  };
}

// Scope watchlists to the verified player and opponent, not the API token.
export function watchScope(playerId, opponentId) {
  return String(playerId) + ":" + String(opponentId);
}

export function readWatches(scope) {
  const list = read().watchlists?.[scope];
  return new Set(Array.isArray(list) ? list.filter(id => /^\d+$/.test(String(id))).map(String) : []);
}

export function savePreferences({ interval, threshold, compact, scope, watches }) {
  try {
    const data = read();
    const watchlists = { ...data.watchlists };
    if (scope) watchlists[scope] = [...watches];
    localStorage.setItem(KEY, JSON.stringify({ interval, threshold, compact, watchlists }));
  } catch { /* Browser storage is optional. */ }
}

export function clearPreferences() {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem("warclock-prefs"); // Remove the old unscoped preferences.
  } catch { /* Browser storage is optional. */ }
}
