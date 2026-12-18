import { now } from "./model.mjs";

const API_ORIGIN = "https://api.torn.com/v2/";
const REQUEST_TIMEOUT = 12_000;

function list(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).map(([id, item]) => ({ id, ...item }));
}

export function normalizeMembers(data) {
  return list(data.members)
    .filter(item => item.id && item.name)
    .map(item => ({
      id: String(item.id),
      name: String(item.name),
      level: item.level,
      state: String(item.status?.state || "Unknown"),
      until: Number(item.status?.until) || 0,
    }));
}

export function normalizeWars(data, own) {
  return list(data.rankedwars || data.ranked_wars || data.ranked)
    .map(item => {
      const details = item.war || item;
      const factions = list(item.factions || details.factions);
      const ours = factions.find(f => String(f.id) === String(own));
      if (!ours) return null;
      const enemy = factions.find(f => String(f.id) !== String(own));
      return {
        start: Number(details.start) || 0, end: Number(details.end) || 0,
        ours: ours.name, enemy: enemy?.name, opponent: enemy?.id,
        ourScore: ours.score, enemyScore: enemy?.score,
      };
    })
    .filter(war => war?.opponent && war.start)
    .sort((a, b) => b.start - a.start);
}

export class TornApi {
  #key;
  constructor(key) {
    if (!key.trim()) throw new Error("Enter your Torn API key.");
    this.#key = key.trim();
  }

  async request(path, signal) {
    const url = new URL(path, API_ORIGIN);
    if (url.origin !== "https://api.torn.com") throw new Error("Invalid API endpoint.");
    url.searchParams.set("comment", "Warclock");
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetch(url, {
      headers: { Authorization: "ApiKey " + this.#key, Accept: "application/json" },
      signal: combined, cache: "no-store", referrerPolicy: "no-referrer",
      credentials: "omit", redirect: "error",
    });
    let data;
    try { data = await response.json(); }
    catch { throw new Error("Torn returned a non-JSON response (HTTP " + response.status + ")."); }
    if (!response.ok || !data || data.error) {
      throw new Error(data?.error?.error || "Torn API returned HTTP " + response.status);
    }
    return data;
  }

  async getWars(factionId, signal) {
    return normalizeWars(await this.request("faction/" + factionId + "/rankedwars", signal), factionId);
  }

  async getMembers(factionId, signal) {
    const data = await this.request("faction/" + factionId + "/members", signal);
    const members = normalizeMembers(data);
    if (!members.length) throw new Error("No members returned for that faction.");
    return members;
  }

  async connect(manualOpponent, signal) {
    const data = await this.request("user/faction", signal);
    const faction = data.faction || data;
    const own = faction.id || faction.faction_id;
    if (!own) throw new Error("No faction found for this key.");
    let found;
    try {
      const wars = await this.getWars(own, signal);
      found = wars.find(w => !w.end || w.end > now());
    } catch (error) {
      if (!manualOpponent || signal?.aborted) throw error;
    }
    const enemy = manualOpponent || found?.opponent;
    if (!enemy) throw new Error("No current ranked war detected. Enter an opponent faction ID.");
    if (String(own) === String(enemy)) throw new Error("Opponent faction must differ from your own.");
    const members = await this.getMembers(enemy, signal);
    const matched = String(enemy) === String(found?.opponent);
    const war = matched ? found : { start: 0, end: 0 };
    war.ours ||= faction.name || "Your faction";
    war.enemy ||= "Faction #" + enemy;
    return { own, enemy, members, war };
  }
}
