import { now } from "./model.mjs";

const API_ORIGIN = "https://api.torn.com/v2/";
const REQUEST_TIMEOUT = 12_000;
const idPattern = /^\d+$/;
const validId = value => idPattern.test(String(value)) && Number(value) > 0;

function list(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).map(([id, item]) => ({ id, ...item }));
}

export function normalizeMembers(data) {
  const seen = new Set();
  return list(data.members)
    .filter(item => {
      if (!item || !validId(item.id) || typeof item.name !== "string" || seen.has(String(item.id))) return false;
      seen.add(String(item.id));
      return true;
    })
    .map(item => ({
      id: String(item.id),
      name: item.name,
      level: item.level,
      state: String(item.status?.state || "Unknown"),
      until: Number(item.status?.until) || 0,
    }));
}

export function normalizeWars(data, own) {
  // The current wars selection returns a single ranked war or null.
  // Also accept the rankedwars history response format.
  const ranked = data.wars?.ranked;
  const entries = ranked ? (Array.isArray(ranked) ? ranked : [ranked]) :
    list(data.rankedwars || data.ranked_wars || data.ranked);
  return entries.map(item => {
    const details = item.war || item;
    const factions = list(item.factions || details.factions);
    const ours = factions.find(f => String(f.id) === String(own));
    if (!ours) return null;
    const enemy = factions.find(f => validId(f.id) && String(f.id) !== String(own));
    return {
      id: details.war_id ?? details.id ?? item.id,
      start: Number(details.start) || 0, end: Number(details.end) || 0,
      ours: ours.name, enemy: enemy?.name, opponent: enemy?.id,
      ourScore: ours.score, enemyScore: enemy?.score,
    };
  }).filter(war => war?.opponent && war.start).sort((a,b) => b.start-a.start);
}

export class TornApiError extends Error {
  constructor(message, { code, status, retryAfter } = {}) {
    super(message);
    this.name = "TornApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export class TornApi {
  #key;
  constructor(key) {
    if (!key.trim()) throw new Error("Enter your Torn API key.");
    this.#key = key.trim();
  }

  async request(path, signal) {
    const url = new URL(path, API_ORIGIN);
    if (url.origin !== "https://api.torn.com" || !url.pathname.startsWith("/v2/")) {
      throw new Error("Invalid API endpoint.");
    }
    url.searchParams.set("comment", "Warclock");
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let response;
    try {
      response = await fetch(url, {
        headers: { Authorization: "ApiKey " + this.#key, Accept: "application/json" },
        signal: combined, cache: "no-store", referrerPolicy: "no-referrer",
        credentials: "omit", redirect: "error",
      });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(timeout.aborted ? "Torn API request timed out. Try again." :
        "Could not reach the Torn API. Check your connection or try again later.");
    }
    let data;
    try { data = await response.json(); }
    catch { throw new TornApiError("Torn returned a non-JSON response (HTTP " + response.status + ").", {status: response.status}); }
    if (!response.ok || !data || data.error) {
      const code = Number(data?.error?.code);
      const retryAfter = Number(response.headers.get("Retry-After")) || 0;
      // Do not echo arbitrary server content or credentials in public error messages.
      const messages = {2:"Invalid Torn API key.", 5:"Torn API rate limit reached.", 13:"This API key is inactive.", 16:"This API key does not have the required access."};
      throw new TornApiError(messages[code] || (response.status === 429 ? "Torn API rate limit reached." :
        "Torn API could not complete this request" + (code ? " (code " + code + ")" : " (HTTP " + response.status + ")") + "."),
      {code,status:response.status,retryAfter});
    }
    return data;
  }

  async getWars(factionId, signal) {
    if (!validId(factionId)) throw new Error("Invalid faction ID.");
    const data = await this.request("faction/wars", signal);
    if (!data.wars || !Object.hasOwn(data.wars,"ranked")) throw new Error("Unexpected war response from Torn.");
    return normalizeWars(data, factionId);
  }

  async getMembers(factionId, signal) {
    if (!validId(factionId)) throw new Error("Enter a valid opponent faction ID.");
    const data = await this.request("faction/" + factionId + "/members", signal);
    if (!Array.isArray(data.members) && (!data.members || typeof data.members !== "object")) {
      throw new Error("Unexpected member response from Torn.");
    }
    return normalizeMembers(data);
  }

  async connect(manualOpponent, signal) {
    if (manualOpponent && !validId(manualOpponent)) throw new Error("Enter a valid opponent faction ID.");
    const [basic, factionResponse] = await Promise.all([
      this.request("user/basic", signal), this.request("user/faction", signal),
    ]);
    const profile = basic.profile || basic;
    const faction = factionResponse.faction;
    const playerId = profile.id || profile.player_id;
    if (!validId(playerId)) throw new Error("Could not identify the player associated with this key.");
    const own = faction?.id || faction?.faction_id;
    if (!validId(own)) throw new Error("Your Torn account is not a member of a faction.");
    let found;
    try {
      const wars = await this.getWars(own, signal);
      found = wars.find(w => !w.end || w.end > now());
    } catch (error) {
      if (!manualOpponent || signal?.aborted) throw error;
    }
    const enemy = manualOpponent || found?.opponent || null;
    if (String(own) === String(enemy)) throw new Error("Opponent faction must differ from your own.");
    const matched = enemy && String(enemy) === String(found?.opponent);
    const war = matched ? found : { start: 0, end: 0, ours: faction.name || "Your faction", enemy: enemy ? "Faction #" + enemy : null };
    war.ours ||= faction.name || "Your faction";
    if (enemy) war.enemy ||= "Faction #" + enemy;
    const members = enemy ? await this.getMembers(enemy, signal) : [];
    return { playerId, playerName: profile.name || "", own, enemy, members, war };
  }
}
