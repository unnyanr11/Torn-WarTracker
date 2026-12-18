import { now, demoData, rosterModel } from "./model.mjs";
import { TornApi } from "./api.mjs";
import { Dashboard, byId as $ } from "./view.mjs";
import { Alerts } from "./alerts.mjs";
import { readPreferences, savePreferences } from "./preferences.mjs";

const state = {
  ...readPreferences(),
  ...demoData(),
  mode: "demo",
  filter: "watch",
  query: "",
  lastSync: 0,
  nextPollAt: 0,
  phase: "demo",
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
  if (state.mode === "demo") {
    if (state.members.some(m => m.state === "Hospital" && m.until <= time)) {
      state.members = state.members.map(m => m.state === "Hospital" && m.until <= time ?
        { ...m, state: "Okay", until: 0 } : m);
    }
  }
  const model = rosterModel(state.members, state.watches, state.filter, state.query, time);
  if (!document.hidden) view.render(state, model, time);
  alerts.check(model.rows, state.threshold, message => view.toast(message));
}

function stopPolling() {
  clearTimeout(pollTimer);
  session?.controller.abort();
  session = null;
  state.nextPollAt = 0;
  $("refreshBtn").disabled = false;
}

function schedule(delay = state.interval) {
  clearTimeout(pollTimer);
  state.nextPollAt = 0;
  if (!session) return;
  if (!navigator.onLine) {
    state.phase = "offline";
    render();
    return;
  }
  state.nextPollAt = now() + delay;
  pollTimer = setTimeout(refresh, delay * 1000);
  render();
}

async function refresh() {
  const current = session;
  if (!current) {
    view.toast("Demo timers are running locally");
    return;
  }
  if (current.busy) return;
  clearTimeout(pollTimer);
  if (!navigator.onLine) {
    state.phase = "offline";
    state.nextPollAt = 0;
    render();
    return;
  }
  state.phase = "refreshing";
  state.nextPollAt = 0;
  render();
  current.busy = true;
  $("refreshBtn").disabled = true;
  const signal = current.controller.signal;

  try {
    const members = await current.api.getMembers(current.enemy, signal);
    if (session !== current) return;
    state.members = members;
    state.lastSync = now();
    current.failures = 0;
    state.phase = "synced";
    view.notice();
    render();

    if (now() - current.lastWarSync >= WAR_REFRESH_SECONDS) {
      current.lastWarSync = now();
      try {
        const wars = await current.api.getWars(current.own, signal);
        if (session !== current) return;
        // Keep the selected opponent; do not switch the user's roster silently.
        const match = wars.find(w => String(w.opponent) === String(current.enemy) &&
          (!state.war?.start || w.start === state.war.start));
        if (match) {
          state.war = { ...state.war, ...match };
          render();
        }
      } catch (error) {
        if (session === current) view.notice("Roster synced, but war score update failed. " + error.message);
      }
    }
  } catch (error) {
    if (session !== current) return;
    current.failures++;
    state.phase = navigator.onLine ? "retry" : "offline";
    view.notice("Sync failed. Timers are estimates until the next successful API update. " + error.message);
  } finally {
    current.busy = false;
    if (session === current) {
      $("refreshBtn").disabled = false;
      if (!navigator.onLine) state.phase = "offline";
      const retry = Math.min(120, Math.max(30, state.interval) * 2 ** Math.min(current.failures - 1, 3));
      schedule(current.failures ? retry : state.interval);
    }
  }
}

function resetDemo() {
  stopPolling();
  connectController?.abort();
  connectController = null;
  Object.assign(state, demoData(), { mode: "demo", filter: "watch", lastSync: 0, nextPollAt: 0, phase: "demo" });
  alerts.reset();
  view.connection(false);
  view.notice();
  render();
}

function toggleWatch(id) {
  if (state.watches.has(id)) {
    state.watches.delete(id);
    if (state.mode === "live") state.savedWatches.delete(id);
  } else {
    state.watches.add(id);
    if (state.mode === "live") state.savedWatches.add(id);
  }
  savePreferences(state);
  render();
}

async function handleConnect(event) {
  event.preventDefault();
  if (connectController) return;
  const controller = new AbortController();
  connectController = controller;
  $("connectSubmit").disabled = true;
  view.set("connectError", "");
  try {
    const api = new TornApi($("apiKey").value);
    const result = await api.connect($("enemyId").value.trim(), controller.signal);
    if (controller.signal.aborted) return;
    stopPolling();
    session = {
      api, own: result.own, enemy: result.enemy, controller: new AbortController(),
      busy: false, failures: 0, lastWarSync: now(),
    };
    const watches = new Set(result.members.filter(member => state.savedWatches.has(member.id)).map(member => member.id));
    Object.assign(state, {
      members: result.members, war: result.war, watches, mode: "live",
      filter: watches.size ? "watch" : "all", lastSync: now(), phase: "synced",
    });
    alerts.reset();
    view.connection(true);
    view.notice();
    render();
    $("connectDialog").close();
    view.toast("Torn roster connected");
    schedule();
  } catch (error) {
    if (!controller.signal.aborted) view.set("connectError", error.message || "Connection failed");
  } finally {
    if (connectController === controller) {
      connectController = null;
      $("connectSubmit").disabled = false;
      if (!$("connectDialog").open) $("apiKey").value = "";
    }
  }
}

$("connectBtn").addEventListener("click", () => $("connectDialog").showModal());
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
  } catch {
    view.toast("Audio is unavailable in this browser");
  }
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
applyDensity();

$("pollInterval").value = state.interval;
$("alertThreshold").value = state.threshold;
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
  resetDemo();
  $("settingsDialog").close();
});

// Align local updates to whole seconds and avoid doing visual work in a hidden tab.
// Absolute timestamps prevent drift even when the browser delays callbacks.
function tick() {
  render();
  clearTimeout(tickTimer);
  tickTimer = setTimeout(tick, 1000 - Date.now() % 1000 + 4);
}
tick();
window.addEventListener("offline", () => {
  if (!session) return;
  clearTimeout(pollTimer);
  state.nextPollAt = 0;
  state.phase = "offline";
  view.notice("Offline. Showing the last known roster and estimated hospital timers.");
  render();
});
window.addEventListener("online", () => {
  if (session && !session.busy) refresh();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  render();
  if (session && navigator.onLine && state.nextPollAt && now() >= state.nextPollAt && !session.busy) refresh();
});
