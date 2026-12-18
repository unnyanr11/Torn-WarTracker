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
  className(ref.element, "row " + p.key);
  if (ref.element.dataset.priority !== p.key) ref.element.dataset.priority = p.key;
  text(ref.avatar, member.name.slice(0, 2).toUpperCase());
  text(ref.name, member.name);
  text(ref.info, "#" + member.id + " · Lv " + (member.level ?? "—"));
  text(ref.status, member.state);
  text(ref.timer, p.left === null || p.key === "ready" ? "—" : formatTimer(p.left));
  text(ref.hint, p.key === "ready" ? "Available" : p.left === 0 ? "Awaiting sync" : p.left === null ? "No timer" : "remaining");
  text(ref.priority, p.label);
  className(ref.watch, "watch" + (watched ? " on" : ""));
  attribute(ref.watch, "aria-pressed", watched);
  text(ref.watch, watched ? "✓ Watching" : "+ Watch");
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

  connection(live) {
    byId("connection").classList.toggle("live", live);
    this.set("connectionText", live ? "Connected" : "Demo mode");
    this.set("connectBtn", live ? "Change connection" : "Connect Torn API");
  }

  render(state, model, time) {
    const { war, filter, mode, lastSync, interval } = state;
    const { watched, ready, critical, next, groups } = model;
    this.set("watchedCount", watched);
    this.set("readyCount", ready);
    this.set("criticalCount", critical);
    this.set("nextTimer", next === null ? "—" : formatTimer(next));
    this.set("yourFaction", war?.ours || "Your faction");
    this.set("enemyFaction", war?.enemy || "Unknown");
    this.set("yourScore", war?.ourScore != null ? "Score: " + war.ourScore : "—");
    this.set("enemyScore", war?.enemyScore != null ? "Score: " + war.enemyScore : "—");
    const start = war?.start || 0;
    const ended = war?.end && war.end <= time;
    this.set("warLabel", ended ? "War ended" : !start ? "War start" : start > time ? "War begins in" : "Since war began");
    this.set("warTimer", ended ? "Finished" : start ? formatWarTimer(Math.abs(start - time)) : "Not known");
    this.set("warDate", start ? new Date(start * 1000).toLocaleString() : "No scheduled war detected");
    this.set("syncText", mode === "demo" ? "Sample data · local countdowns" :
      "Last roster sync " + Math.max(0, time - lastSync) + "s ago · " + interval + "s refresh");

    for (const button of this.#filters) {
      const selected = button.dataset.filter === filter;
      button.classList.toggle("selected", selected);
      attribute(button, "aria-pressed", selected);
    }
    this.#renderRoster(groups, filter);
  }

  #renderRoster(groups, filter) {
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
    text(this.#empty, filter === "watch" ? "No watched players. Select All members to add players." : "No players match this filter.");
    this.#layout = layout;

    if (animate) {
      for (const [id, ref] of this.#rows) {
        const oldTop = before.get(id);
        if (oldTop === undefined) continue;
        const delta = oldTop - ref.element.getBoundingClientRect().top;
        if (delta) ref.element.animate(
          [{ transform: "translateY(" + delta + "px)" }, { transform: "translateY(0)" }],
          { duration: 300, easing: "cubic-bezier(.2,.85,.25,1)" },
        );
      }
    }
  }
}
