// Output only. Quiet Hand never opens a microphone.

export class Tone {
  constructor() {
    this.volume = 0.5;
    this.muted = false;
    this.context = null;
    this.playing = [];
  }

  /** Call from a click or key press, or the browser will keep audio asleep. */
  wake() {
    try {
      this.context ??= new AudioContext();
      this.context.resume().catch(() => {});
    } catch {
      this.context = null; // The light still works without sound.
    }
  }

  #play(notes, seconds, level) {
    if (!this.context || this.muted || seconds <= 0) return;
    this.hush();
    const t = this.context.currentTime;
    const gain = this.context.createGain();
    const peak = Math.max(0.0001, level * this.volume);
    const fade = Math.min(0.25, seconds / 3);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.05);
    gain.gain.setValueAtTime(peak, t + Math.max(0.05, seconds - fade));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    gain.connect(this.context.destination);
    this.playing = notes.map((hz) => {
      const osc = this.context.createOscillator();
      osc.frequency.value = hz;
      osc.connect(gain);
      osc.start(t);
      osc.stop(t + seconds + 0.02);
      return osc;
    });
  }

  /** Lasts as long as the rest window should. */
  rest(seconds) {
    this.#play([196, 294], seconds, 0.22);
  }

  /** Identical for every test stroke, so it gives nothing away. */
  go() {
    this.#play([392], 0.2, 0.3);
  }

  hush() {
    for (const osc of this.playing) {
      try {
        osc.stop();
      } catch {
        // Already finished.
      }
    }
    this.playing = [];
  }
}
