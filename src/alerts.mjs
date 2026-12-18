import { formatTimer } from "./model.mjs";

export class Alerts {
  #audio;
  #seen = new Map();
  enabled = false;

  reset() { this.#seen.clear(); }

  async toggle() {
    if (this.enabled) {
      this.enabled = false;
      return false;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) throw new Error("Audio is unavailable in this browser.");
    this.#audio ||= new AudioContext();
    await this.#audio.resume();
    this.enabled = true;
    this.reset();
    this.#beep();
    return true;
  }

  check(rows, threshold, notify) {
    if (!this.enabled) return;
    const active = new Set();
    for (const { member, priority, watched } of rows) {
      if (!watched || priority.key === "ready" || priority.left === null || priority.left === 0) continue;
      active.add(member.id);
      if (priority.left > threshold || this.#seen.get(member.id) === member.until) continue;
      this.#seen.set(member.id, member.until);
      this.#beep();
      notify(member.name + " · " + formatTimer(priority.left) + " remaining");
    }
    for (const id of this.#seen.keys()) if (!active.has(id)) this.#seen.delete(id);
  }

  #beep() {
    if (!this.#audio) return;
    try {
      const oscillator = this.#audio.createOscillator(), gain = this.#audio.createGain();
      const time = this.#audio.currentTime;
      oscillator.type = "sine";
      oscillator.frequency.value = 740;
      gain.gain.setValueAtTime(.06, time);
      gain.gain.exponentialRampToValueAtTime(.001, time + .23);
      oscillator.connect(gain);
      gain.connect(this.#audio.destination);
      oscillator.start(time);
      oscillator.stop(time + .24);
    } catch { /* Audio may be suspended by browser power-saving settings. */ }
  }
}
