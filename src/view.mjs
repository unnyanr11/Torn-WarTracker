import { formatTimer, formatWarTimer } from "./model.mjs";

export const byId = id => document.getElementById(id);

function text(node, value) {
  const next = String(value);
  if (node.textContent !== next) node.textContent = next;
}

function className(node, value) {
  if (node.className !== value) node.className = value;
}

function attribute(node, name, value) {
  const next = String(value);
  if (node.getAttribute(name) !== next) node.setAttribute(name, next);
}

const ROW_TEMPLATE = '<div class="person"><div class="avatar" aria-hidden="true"></div><div><strong></strong><small></small></div></div><div class="status"><span class="pill"></span></div><div class="timer"><span></span><small></small></div><div class="priority"></div><button class="watch" type="button"></button>';
const GROUPS = [
  ["ready", "Ready now", "green"],
  ["hospital", "Hospital countdown", "red"],
  ["other", "Other statuses", ""],
];

function createRow(id) {
  const element = document.createElement("div");
  element.dataset.id = id;
  element.innerHTML = ROW_TEMPLATE; // Static template only; API data is assigned as text.
  const [person, status, timer, priority, watch] = element.children;
  watch.dataset.watch = id;
  return {
    element, avatar: person.querySelector(".avatar"), name: person.querySelector("strong"),
    info: person.querySelector("small"), status: status.firstElementChild,
    timer: timer.firstElementChild, hint: timer.lastElementChild, priority, watch,
  };
}

function updateRow(ref, { member, priority: p, watched }) {
  // A member object belongs to one API snapshot. Static details need updating
  // only when that snapshot changes, not on every countdown tick.
  if (ref.member !== member) {
    text(ref.avatar, member.name.slice(0, 2).toUpperCase());
    text(ref.name, member.name);
    text(ref.info, "#" + member.id + " · Lv " + (member.level ?? "—"));
    text(ref.status, member.state);
    attribute(ref.watch, "aria-label", "Watch " + member.name);
    ref.member = member;
  }
  if (ref.priorityKey !== p.key || ref.priorityLabel !== p.label) {
    className(ref.element, "row " + p.key);
    ref.element.dataset.priority = p.key;
    text(ref.priority, p.label);
    ref.priorityKey = p.key;
    ref.priorityLabel = p.label;
  }
  text(ref.timer, p.left === null || p.key === "ready" ? "—" : formatTimer(p.left));
  text(ref.hint, p.key === "ready" ? "Available" : p.left === 0 ? "Awaiting sync" : p.left === null ? "No timer" : "remaining");
  if (ref.watched !== watched) {
    className(ref.watch, "watch" + (watched ? " on" : ""));
    attribute(ref.watch, "aria-pressed", watched);
    text(ref.watch, watched ? "✓ Watching" : "+ Watch");
    ref.watched = watched;
  }
}

export class Dashboard {
  #rows = new Map();
  #groups = new Map();
  #layout = "";
  #roster = byId("roster");
  #filters = [...document.querySelectorAll("[data-filter]")];
  #elements = new Map();
  #empty = document.createElement("div");
  #reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  #toastTimer;
  #lastWar;

  constructor() {
    for (const [key, label, tone] of GROUPS) {
      const element = document.createElement("div");
      const header = document.createElement("div");
      header.className = "group " + tone;
      const title = document.createElement("span");
      title.textContent = label;
      const count = document.createElement("span");
      header.append(title, count);
      const body = document.createElement("div");
      element.append(header, body);
      this.#roster.append(element);
      this.#groups.set(key, { element, count, body });
    }
    this.#empty.className = "empty";
    this.#roster.append(this.#empty);
  }

  set(id, value) {
    if (!this.#elements.has(id)) this.#elements.set(id, byId(id));
    text(this.#elements.get(id), value);
  }

  notice(message = "") {
    this.set("notice", message);
    byId("notice").hidden = !message;
  }

  toast(message) {
    this.set("toast", message);
    byId("toast").hidden = false;
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => { byId("toast").hidden = true; }, 3500);
  }

  clearToast() {
    clearTimeout(this.#toastTimer);
    byId("toast").hidden = true;
    this.set("toast", "");
  }

  connection(live) {
    byId("connection").classList.toggle("live", live);
    this.set("connectionText", live ? "Connected" : "Not connected");
    byId("workspace").hidden = !live;
    byId("welcome").hidden = live;
    byId("refreshBtn").disabled = !live;
    byId("soundBtn").disabled = !live;
    byId("disconnectBtn").disabled = !live;
    this.set("connectBtn", live ? "Change connection" : "Connect Torn API");
  }

  render(state, model, time) {
    const { war, filter, mode, lastSync, interval, phase, nextPollAt } = state;
    const { watched, ready, critical, next, nextName, total, groups } = model;
    this.set("watchedCount", watched);
    this.set("readyCount", ready);
    this.set("criticalCount", critical);
    this.set("nextTimer", next === null ? "—" : formatTimer(next));
    this.set("nextName", nextName || "No hospital timers");
    this.set("rosterTotal", "of " + total + " members");
    const shown = Object.values(groups).reduce((sum, rows) => sum + rows.length, 0);
    this.set("rosterSummary", shown + " shown · shortest hospital time first");
    if (this.#lastWar !== war) {
      this.set("yourFaction", war?.ours || "Your faction");
      this.set("enemyFaction", war?.enemy || "Unknown");
      this.set("yourScore", war?.ourScore != null ? Number(war.ourScore).toLocaleString() + " pts" : "—");
      this.set("enemyScore", war?.enemyScore != null ? Number(war.enemyScore).toLocaleString() + " pts" : "—");
      const own = Number(war?.ourScore), enemy = Number(war?.enemyScore);
      const sum = own + enemy, valid = Number.isFinite(sum) && sum > 0 && own >= 0 && enemy >= 0;
      for (const [id, score] of [["ownMeter", own], ["enemyMeter", enemy]]) {
        const meter = byId(id);
        meter.hidden = !valid;
        if (valid) meter.value = 100 * score / sum;
      }
      this.set("warDate", war?.start ? new Date(war.start * 1000).toLocaleString() : "No scheduled war detected");
      this.#lastWar = war;
    }
    const start = war?.start || 0;
    const ended = war?.end && war.end <= time;
    this.set("warLabel", ended ? "War ended" : !start ? "War start" : start > time ? "War begins in" : "Since war began");
    this.set("warTimer", ended ? "Finished" : start ? formatWarTimer(Math.abs(start - time)) : "Not known");
    const title = { disconnected: "Not connected", waiting: "Waiting for a ranked war", synced: "Roster synced", refreshing: "Refreshing roster", retry: "Sync delayed", offline: "Offline", paused: "Connection needs attention" };
    const label = title[phase] || title.disconnected;
    const dot = byId("syncDot");
    if (dot.dataset.phase !== phase) dot.dataset.phase = phase;
    this.set("syncTitle", label);
    this.set("syncText", mode === "disconnected" ? "Connect your own Torn API key" : "Last update " + Math.max(0, time - lastSync) + "s ago");
    this.set("nextSync", mode === "disconnected" ? "No API requests running" :
      phase === "offline" ? "Waiting for connection" : phase === "paused" ? "Reconnect with a valid API key" : phase === "refreshing" ? "Fetching from Torn" :
      nextPollAt ? "Next refresh in " + formatTimer(Math.max(0, nextPollAt - time)) : interval + "s refresh");

    for (const button of this.#filters) {
      const selected = button.dataset.filter === filter;
      button.classList.toggle("selected", selected);
      attribute(button, "aria-pressed", selected);
    }
    this.#renderRoster(groups, filter, Boolean(war?.enemy), total);
  }

  #renderRoster(groups, filter, hasOpponent, total) {
    const ids = new Set();
    const layout = GROUPS.map(([key]) => groups[key].map(row => row.member.id).join(",")).join("|");
    const changed = layout !== this.#layout;
    const animate = changed && !this.#reducedMotion.matches;
    const before = animate ? new Map([...this.#rows].map(([id, ref]) =>
      [id, ref.element.getBoundingClientRect().top])) : null;

    for (const [key] of GROUPS) {
      const group = this.#groups.get(key);
      const rows = groups[key];
      group.element.hidden = rows.length === 0;
      text(group.count, rows.length);
      let cursor = group.body.firstElementChild;
      for (const row of rows) {
        const id = row.member.id;
        ids.add(id);
        let ref = this.#rows.get(id);
        if (!ref) {
          ref = createRow(id);
          this.#rows.set(id, ref);
        }
        updateRow(ref, row);
        // Preserve the row and its focus; only move nodes when their position changes.
        if (changed && ref.element !== cursor) group.body.insertBefore(ref.element, cursor);
        cursor = ref.element.nextElementSibling;
      }
    }

    for (const [id, ref] of this.#rows) {
      if (!ids.has(id)) {
        ref.element.remove();
        this.#rows.delete(id);
      }
    }
    this.#empty.hidden = ids.size > 0;
    text(this.#empty, !hasOpponent ? "No ranked war is currently scheduled. Warclock will check for a war automatically. You can also change the connection to enter an opponent faction ID." : total === 0 ? "The faction has no members returned by Torn." : filter === "watch" ? "No watched players. Select All members to add players." : "No players match this filter.");
    this.#layout = layout;

    if (animate) {
      for (const [id, ref] of this.#rows) {
        const oldTop = before.get(id);
        if (oldTop === undefined) continue;
        const delta = oldTop - ref.element.getBoundingClientRect().top;
        if (delta && ref.element.animate) ref.element.animate(
          [{ transform: "translateY(" + delta + "px)" }, { transform: "translateY(0)" }],
          { duration: 300, easing: "cubic-bezier(.2,.85,.25,1)" },
        );
      }
    }
  }
}
