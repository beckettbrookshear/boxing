// All sounds are synthesized with WebAudio, so there are no audio files to load.
// Swap these out for recorded samples later when moving to high-detail assets.

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.startCrowd();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  get ok() { return this.enabled && this.ctx && this.ctx.state === 'running'; }

  noiseBurst({ freq = 800, q = 1, dur = 0.1, gain = 0.5, type = 'bandpass' }) {
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  tone({ freq = 100, endFreq = freq, dur = 0.15, gain = 0.5, type = 'sine', delay = 0 }) {
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  punch(strength = 1) {
    if (!this.ok) return;
    this.tone({ freq: 140 + 40 * strength, endFreq: 45, dur: 0.12 + 0.06 * strength, gain: 0.6 + 0.3 * strength });
    this.noiseBurst({ freq: 1200, q: 0.8, dur: 0.07 + 0.04 * strength, gain: 0.35 + 0.25 * strength });
  }

  block() {
    if (!this.ok) return;
    this.noiseBurst({ freq: 2500, q: 2, dur: 0.06, gain: 0.3 });
    this.tone({ freq: 300, endFreq: 180, dur: 0.06, gain: 0.2, type: 'triangle' });
  }

  whoosh() {
    if (!this.ok) return;
    this.noiseBurst({ freq: 600, q: 0.6, dur: 0.12, gain: 0.12, type: 'highpass' });
  }

  // Rising charge as a power move winds up.
  powerUp() {
    if (!this.ok) return;
    this.tone({ freq: 160, endFreq: 760, dur: 0.38, gain: 0.3, type: 'sawtooth' });
    this.tone({ freq: 240, endFreq: 1140, dur: 0.38, gain: 0.15, type: 'square' });
    this.noiseBurst({ freq: 1800, q: 0.7, dur: 0.35, gain: 0.25 });
  }

  // Heavy boom when a power move connects.
  powerHit(final = true) {
    if (!this.ok) return;
    this.punch(final ? 1.7 : 0.9);
    if (!final) return;
    this.tone({ freq: 95, endFreq: 30, dur: 0.5, gain: 0.8 });
    this.noiseBurst({ freq: 350, q: 0.5, dur: 0.4, gain: 0.6, type: 'lowpass' });
  }

  // Short chime when the power meter fills.
  powerReady() {
    if (!this.ok) return;
    this.tone({ freq: 660, endFreq: 660, dur: 0.12, gain: 0.18, type: 'triangle' });
    this.tone({ freq: 990, endFreq: 990, dur: 0.2, gain: 0.18, type: 'triangle', delay: 0.1 });
  }

  bell(times = 1) {
    if (!this.ok) return;
    for (let i = 0; i < times; i++) {
      const d = i * 0.35;
      for (const [f, gn] of [[880, 0.25], [1320, 0.12], [2210, 0.08], [3170, 0.04]]) {
        this.tone({ freq: f, endFreq: f * 0.995, dur: 1.4, gain: gn, delay: d, type: 'sine' });
      }
    }
  }

  tick() {
    if (!this.ok) return;
    this.tone({ freq: 220, endFreq: 200, dur: 0.18, gain: 0.35, type: 'square' });
  }

  startCrowd() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.5;
    this.crowdGain = this.ctx.createGain();
    this.crowdGain.gain.value = 0.05;
    src.connect(f).connect(this.crowdGain).connect(this.master);
    src.start();
  }

  cheer(level = 1) {
    if (!this.ok || !this.crowdGain) return;
    const g = this.crowdGain.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.05 + 0.25 * level, t + 0.15);
    g.linearRampToValueAtTime(0.05, t + 1.5 + level);
  }
}
