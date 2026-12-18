import { now, rosterModel } from "./model.mjs";
import { TornApi } from "./api.mjs";
import { Dashboard, byId as $ } from "./view.mjs";
import { Alerts } from "./alerts.mjs";
import { readPreferences, readWatches, savePreferences, clearPreferences, watchScope } from "./preferences.mjs";

const state = {
  ...readPreferences(),
  members: [], watches: new Set(), scope: null, war: null,
  mode: "disconnected", filter: "all", query: "",
  lastSync: 0, nextPollAt: 0, phase: "disconnected",
};

const view = new Dashboard();
const alerts = new Alerts();
let session = null;
let connectController = null;
let pollTimer;
let tickTimer;
const WAR_REFRESH_SECONDS = 60;

function render() {
  if (document.hidden && !alerts.enabled) return;
  const time = now();
  const model = rosterModel(state.members, state.watches, state.filter, state.query, time);
  if (!document.hidden) view.render(state, model, time);
  if (state.mode === "live" && state.phase !== "paused") {
    alerts.check(model.rows, state.threshold, message => view.toast(message));
  }
}

function stopPolling() {
  clearTimeout(pollTimer);
  session?.controller.abort();
  session = null;
  state.nextPollAt = 0;
}

function schedule(delay = session?.enemy ? state.interval : WAR_REFRESH_SECONDS) {
  clearTimeout(pollTimer);
  state.nextPollAt = 0;
  if (!session || session.paused) return;
  if (!navigator.onLine) {
    state.phase = "offline";
    render();
    return;
  }
  state.nextPollAt = now() + delay;
  pollTimer = setTimeout(refresh, delay * 1000);
  render();
}

function selectRoster(current, enemy, members, war) {
  current.enemy = enemy;
  state.scope = enemy ? watchScope(current.playerId, enemy) : null;
  state.watches = state.scope ? readWatches(state.scope) : new Set();
  state.members = members;
  state.war = war;
  state.filter = state.watches.size ? "watch" : "all";
  state.query = "";
  $("search").value = "";
  alerts.reset();
}

async function refresh() {
  const current = session;
  if (!current || current.busy || current.paused) return;
  clearTimeout(pollTimer);
  state.nextPollAt = 0;
  if (!navigator.onLine) {
    state.phase = "offline";
    render();
    return;
  }
  current.busy = true;
  state.phase = "refreshing";
  $("refreshBtn").disabled = true;
  render();
  const signal = current.controller.signal;
  let retryAfter = 0;

  try {
    if (!current.enemy) {
      const wars = await current.api.getWars(current.own, signal);
      if (session !== current) return;
      const match = wars.find(w => !w.end || w.end > now());
      if (match) {
        const members = await current.api.getMembers(match.opponent, signal);
        if (session !== current) return;
        selectRoster(current, match.opponent, members, match);
      }
      current.lastWarSync = now();
    } else {
      const members = await current.api.getMembers(current.enemy, signal);
      if (session !== current) return;
      state.members = members;
      if (now() - current.lastWarSync >= WAR_REFRESH_SECONDS) {
        current.lastWarSync = now();
        try {
          const wars = await current.api.getWars(current.own, signal);
          if (session !== current) return;
          const match = wars.find(w => String(w.opponent) === String(current.enemy) &&
            (!state.war?.start || w.start === state.war.start));
          if (match) state.war = { ...state.war, ...match };
        } catch (error) {
          if (session !== current) return;
          if ([2,13,16].includes(error.code)) throw error;
          view.notice("Roster updated, but the war score could not be refreshed. " + error.message);
          retryAfter = error.retryAfter || 0;
          state.lastSync = now();
          state.phase = "synced";
          current.failures = 0;
          render();
          return;
        }
      }
    }
    if (session !== current) return;
    state.lastSync = now();
    current.failures = 0;
    state.phase = current.enemy ? "synced" : "waiting";
    view.notice();
    render();
  } catch (error) {
    if (session !== current) return;
    current.failures++;
    retryAfter = error.retryAfter || (error.code === 5 || error.status === 429 ? 60 : 0);
    current.paused = [2,13,16].includes(error.code);
    state.phase = current.paused ? "paused" : navigator.onLine ? "retry" : "offline";
    view.notice(current.paused ? "Connection paused. " + error.message + " Reconnect with a valid Public Access key." :
      "Sync failed. Showing the last known data. " + error.message);
  } finally {
    current.busy = false;
    if (session === current) {
      $("refreshBtn").disabled = current.paused;
      const base = current.enemy ? state.interval : WAR_REFRESH_SECONDS;
      const retry = Math.min(180, Math.max(30, base) * 2 ** Math.min(Math.max(current.failures - 1, 0), 3));
      const delay = Math.max(retryAfter, current.failures ? retry : base);
      if (!current.paused) schedule(delay);
      else render();
    }
  }
}

function disconnect() {
  stopPolling();
  connectController?.abort();
  connectController = null;
  Object.assign(state, { members: [], watches: new Set(), scope: null, war: null,
    mode: "disconnected", filter: "all", query: "", lastSync: 0, nextPollAt: 0, phase: "disconnected" });
  $("search").value = "";
  $("apiKey").value = "";
  $("enemyId").value = "";
  $("connectSubmit").disabled = false;
  alerts.enabled = false;
  alerts.reset();
  view.set("soundBtn", "Sound off");
  $("soundBtn").setAttribute("aria-pressed", "false");
  view.connection(false);
  view.notice();
  view.clearToast();
  render();
}

function toggleWatch(id) {
  if (!session?.enemy || !state.members.some(m => m.id === id)) return;
  if (state.watches.has(id)) state.watches.delete(id);
  else state.watches.add(id);
  savePreferences(state);
  render();
}

async function handleConnect(event) {
  event.preventDefault();
  if (connectController) return;
  const controller = new AbortController();
  connectController = controller;
  const submit = $("connectSubmit");
  submit.disabled = true;
  view.set("connectSubmit", "Connecting…");
  view.set("connectError", "");
  try {
    const api = new TornApi($("apiKey").value);
    const result = await api.connect($("enemyId").value.trim(), controller.signal);
    if (controller.signal.aborted) return;
    stopPolling();
    session = {
      api, own: result.own, enemy: result.enemy, playerId: result.playerId,
      controller: new AbortController(), busy: false, paused: false, failures: 0, lastWarSync: now(),
    };
    selectRoster(session, result.enemy, result.members, result.war);
    Object.assign(state, { mode: "live", lastSync: now(), phase: result.enemy ? "synced" : "waiting" });
    view.connection(true);
    view.set("connectionText", result.playerName ? "Connected · " + result.playerName : "Connected");
    view.notice();
    render();
    $("connectDialog").close();
    view.toast(result.enemy ? "Torn roster connected" : "Connected. Waiting for a ranked war.");
    schedule();
  } catch (error) {
    if (!controller.signal.aborted) view.set("connectError", error.message || "Connection failed");
  } finally {
    if (connectController === controller) {
      connectController = null;
      submit.disabled = false;
      view.set("connectSubmit", "Connect");
      if (!$("connectDialog").open) $("apiKey").value = "";
    }
  }
}

function openConnect() {
  $("apiKey").value = "";
  $("enemyId").value = "";
  view.set("connectError", "");
  $("connectDialog").showModal();
}

$("connectBtn").addEventListener("click", openConnect);
$("welcomeConnect").addEventListener("click", openConnect);
$("settingsBtn").addEventListener("click", () => $("settingsDialog").showModal());
for (const button of document.querySelectorAll("[data-close]")) {
  button.addEventListener("click", () => $(button.dataset.close).close());
}
$("connectDialog").addEventListener("close", () => {
  connectController?.abort();
  $("apiKey").value = "";
  view.set("connectError", "");
});
$("connectForm").addEventListener("submit", handleConnect);
$("refreshBtn").addEventListener("click", refresh);
$("search").addEventListener("input", event => { state.query = event.target.value; render(); });
for (const button of document.querySelectorAll("[data-filter]")) {
  button.addEventListener("click", () => { state.filter = button.dataset.filter; render(); });
}
$("roster").addEventListener("click", event => {
  const button = event.target.closest("[data-watch]");
  if (button) toggleWatch(button.dataset.watch);
});

$("soundBtn").addEventListener("click", async () => {
  try {
    await alerts.toggle();
    view.set("soundBtn", alerts.enabled ? "Sound on" : "Sound off");
    $("soundBtn").setAttribute("aria-pressed", String(alerts.enabled));
  } catch { view.toast("Audio is unavailable in this browser"); }
});

function applyDensity() {
  document.body.dataset.density = state.compact ? "compact" : "comfortable";
  $("densityBtn").setAttribute("aria-pressed", String(state.compact));
  view.set("densityBtn", state.compact ? "Comfortable" : "Compact");
}
$("densityBtn").addEventListener("click", () => {
  state.compact = !state.compact;
  applyDensity();
  savePreferences(state);
});

function applyPreferences() {
  applyDensity();
  $("pollInterval").value = state.interval;
  $("alertThreshold").value = state.threshold;
}
applyPreferences();
$("pollInterval").addEventListener("change", event => {
  state.interval = Number(event.target.value);
  savePreferences(state);
  if (!session?.busy) schedule();
});
$("alertThreshold").addEventListener("change", event => {
  state.threshold = Number(event.target.value);
  savePreferences(state);
  alerts.reset();
});
$("disconnectBtn").addEventListener("click", () => {
  disconnect();
  $("settingsDialog").close();
});
$("clearPrefsBtn").addEventListener("click", () => {
  clearPreferences();
  Object.assign(state, readPreferences(), { watches: new Set(), filter: "all" });
  alerts.reset();
  applyPreferences();
  render();
  view.toast("Saved watchlists and preferences cleared.");
  $("settingsDialog").close();
});

function tick() {
  if (session) render();
  clearTimeout(tickTimer);
  tickTimer = setTimeout(tick, 1000 - Date.now() % 1000 + 4);
}
view.connection(false);
render();
tick();
window.addEventListener("offline", () => {
  if (!session || session.paused) return;
  clearTimeout(pollTimer);
  state.nextPollAt = 0;
  state.phase = "offline";
  view.notice("Offline. Showing the last known roster and estimated hospital timers.");
  render();
});
window.addEventListener("online", () => {
  if (session && !session.busy && !session.paused) refresh();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  render();
  if (session && navigator.onLine && state.nextPollAt && now() >= state.nextPollAt && !session.busy) refresh();
});
