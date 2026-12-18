export const now = () => Math.floor(Date.now() / 1000);
export const PRIORITIES = Object.freeze([
  [15, "critical", "Critical"],
  [60, "veryhigh", "Very high"],
  [300, "high", "High"],
  [900, "medium", "Medium"],
  [Infinity, "low", "Low"],
]);

const pad = value => String(value).padStart(2, "0");

export function formatTimer(seconds) {
  const n = Math.max(0, Math.ceil(seconds));
  const hours = Math.floor(n / 3600);
  const minutes = Math.floor(n % 3600 / 60);
  return (hours ? pad(hours) + ":" : "") + pad(minutes) + ":" + pad(n % 60);
}

export function formatWarTimer(seconds) {
  const n = Math.max(0, Math.floor(seconds));
  const days = Math.floor(n / 86400);
  const hours = Math.floor(n % 86400 / 3600);
  return (days ? days + "d " : "") + pad(hours) + ":" +
    pad(Math.floor(n % 3600 / 60)) + ":" + pad(n % 60);
}

export function priority(member, time = now()) {
  const state = String(member.state).toLowerCase();
  if (state === "okay") return { key: "ready", label: "Ready", rank: 0, left: 0 };
  if (state !== "hospital") return { key: "other", label: "Unavailable", rank: Infinity, left: null };
  if (!Number.isFinite(member.until) || member.until <= 0) {
    return { key: "other", label: "Time unknown", rank: Infinity, left: null };
  }
  const left = Math.max(0, member.until - time);
  if (left === 0) return { key: "critical", label: "Check status", rank: 0.1, left };
  const [, key, label] = PRIORITIES.find(([limit]) => left <= limit);
  return { key, label, rank: left, left };
}

// Hospital timestamps share the same clock; their relative order does not
// change each second. Cache the ordered snapshot until the roster is replaced.
const orderedSnapshots = new WeakMap();

function orderRank(member) {
  const status = member.state.toLowerCase();
  if (status === "okay") return 0;
  if (status === "hospital" && Number.isFinite(member.until) && member.until > 0) return member.until;
  return Infinity;
}

export function orderedRoster(members) {
  let ordered = orderedSnapshots.get(members);
  if (!ordered) {
    ordered = [...members].sort((a, b) =>
      orderRank(a) - orderRank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    orderedSnapshots.set(members, ordered);
  }
  return ordered;
}

export function rosterModel(members, watches, filter, query, time = now()) {
  const groups = { ready: [], hospital: [], other: [] };
  const rows = orderedRoster(members).map(member => ({ member, priority: priority(member, time), watched: watches.has(member.id) }));
  let watched = 0, ready = 0, critical = 0, next = null, nextName = null;
  const search = query.trim().toLowerCase();
  for (const row of rows) {
    const { member, priority: p } = row;
    if (row.watched) {
      watched++;
      if (p.key === "ready") ready++;
      else if (p.left !== null) {
        if (p.left <= 60) critical++;
        if (next === null || p.left < next) { next = p.left; nextName = member.name; }
      }
    }
    if (filter === "watch" && !row.watched) continue;
    if (filter === "hospital" && member.state.toLowerCase() !== "hospital") continue;
    if (filter === "ready" && p.key !== "ready") continue;
    if (search && !member.name.toLowerCase().includes(search) && !member.id.includes(search)) continue;
    const group = p.key === "ready" ? "ready" : p.left === null ? "other" : "hospital";
    groups[group].push(row);
  }
  return { rows, groups, watched, ready, critical, next, nextName, total: members.length };
}

export function demoData(time = now()) {
  const sample = [
    ["Nightfall", 0, "Okay"], ["Rook", 8, "Hospital"],
    ["Vesper", 42, "Hospital"], ["Ashen", 145, "Hospital"],
    ["Northstar", 450, "Hospital"], ["Cipher", 1450, "Hospital"],
    ["Echo", 0, "Traveling"], ["Kestrel", 700, "Hospital"],
    ["Atlas", 0, "Okay"], ["Sable", 3600, "Hospital"],
  ];
  const members = sample.map(([name, seconds, state], i) => ({
    id: String(900001 + i), name, level: 25 + i * 4, state,
    until: seconds ? time + seconds : 0,
  }));
  return {
    members,
    watches: new Set(members.slice(0, 7).map(m => m.id)),
    war: { start: time + 8894, end: 0, ours: "Iron Vanguard", enemy: "Shadow Syndicate" },
  };
}
