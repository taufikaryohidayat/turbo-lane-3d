// Synthesized Web Audio API arcade SFX engine (zero external audio files needed)
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('turbolane_muted') === '1';
    this.coinCombo = 0;
    this.lastCoinTime = 0;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._ensureEngine();
  }

  setMuted(m) {
    this.muted = m;
    localStorage.setItem('turbolane_muted', m ? '1' : '0');
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(m ? 0 : 0.035, this.ctx.currentTime, 0.05);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  _ensureEngine() {
    if (!this.ctx || this.engineOsc) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = 62;
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();
    this.engineOsc = osc;
    this.engineFilter = filter;
    this.engineGain = gain;
  }

  updateEngine(speedRatio, active, nitro) {
    if (!this.ctx || !this.engineOsc || !this.engineGain) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const baseFreq = 58 + speedRatio * 75 + (nitro ? 38 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(nitro ? 560 : 210 + speedRatio * 180, now, 0.08);
    this.engineGain.gain.setTargetAtTime(nitro ? 0.055 : 0.032, now, 0.08);
  }

  _tone(freq, endFreq, dur, type = 'sine', vol = 0.14, delay = 0) {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playCoin() {
    const now = performance.now();
    if (now - this.lastCoinTime < 650) {
      this.coinCombo = Math.min(10, this.coinCombo + 1);
    } else {
      this.coinCombo = 0;
    }
    this.lastCoinTime = now;
    const pitch = 780 + this.coinCombo * 52;
    this._tone(pitch, pitch * 1.32, 0.12, 'triangle', 0.13);
    this._tone(pitch * 1.5, pitch * 1.5, 0.09, 'sine', 0.08, 0.045);
  }

  playLane() {
    this._tone(260, 140, 0.085, 'sine', 0.08);
  }

  playJump() {
    this._tone(180, 520, 0.18, 'triangle', 0.14);
    this._tone(260, 620, 0.14, 'sine', 0.07, 0.03);
  }

  playSlide() {
    this._tone(340, 95, 0.16, 'sawtooth', 0.07);
  }

  playRamp() {
    this._tone(220, 740, 0.28, 'triangle', 0.16);
    this._tone(440, 1080, 0.24, 'sine', 0.10, 0.05);
  }

  playNearMiss() {
    this._tone(560, 840, 0.11, 'sine', 0.11);
    this._tone(840, 1180, 0.12, 'triangle', 0.09, 0.05);
  }

  playPowerup() {
    this._tone(523, 523, 0.10, 'triangle', 0.14, 0.00);
    this._tone(659, 659, 0.10, 'triangle', 0.14, 0.07);
    this._tone(784, 784, 0.10, 'triangle', 0.14, 0.14);
    this._tone(1046, 1046, 0.24, 'triangle', 0.15, 0.21);
  }

  playShieldBreak() {
    this._tone(720, 140, 0.25, 'sawtooth', 0.15);
    this._tone(980, 260, 0.20, 'triangle', 0.12, 0.03);
  }

  playCrash() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Noise burst for crisp impact crunch
    const len = Math.floor(this.ctx.sampleRate * 0.42);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.4);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);

    this._tone(125, 36, 0.35, 'sawtooth', 0.20);
  }
}
