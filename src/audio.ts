export class GameAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private engineOsc?: OscillatorNode;
  private engineOsc2?: OscillatorNode;
  private engineGain?: GainNode;
  private engineFilter?: BiquadFilterNode;
  private noiseGain?: GainNode;
  enabled = true;
  private lastIndicator = 0;
  radioOn = false; private radioTimer?: number; private radioStep = 0;

  init() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.enabled ? 0.9 : 0;
    this.master.connect(this.ctx.destination);
    // engine: two detuned saws + filtered noise
    this.engineFilter = this.ctx.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 420; this.engineFilter.Q.value = 2.2;
    this.engineGain = this.ctx.createGain(); this.engineGain.gain.value = 0;
    this.engineOsc = this.ctx.createOscillator(); this.engineOsc.type = 'sawtooth'; this.engineOsc.frequency.value = 55;
    this.engineOsc2 = this.ctx.createOscillator(); this.engineOsc2.type = 'square'; this.engineOsc2.frequency.value = 28;
    const g2 = this.ctx.createGain(); g2.gain.value = 0.55;
    this.engineOsc.connect(this.engineFilter); this.engineOsc2.connect(g2); g2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.engineOsc.start(); this.engineOsc2.start();
    const noise = this.noiseSource();
    const noiseFilter = this.ctx.createBiquadFilter(); noiseFilter.type = 'bandpass'; noiseFilter.frequency.value = 900; noiseFilter.Q.value = 0.55;
    this.noiseGain = this.ctx.createGain(); this.noiseGain.gain.value = 0;
    noise.connect(noiseFilter); noiseFilter.connect(this.noiseGain); this.noiseGain.connect(this.master); noise.start();
    this.cityAmbience();
  }
  private noiseSource() {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) { const white = Math.random() * 2 - 1; last = (last + 0.025 * white) / 1.025; data[i] = last * 3.2; }
    const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true; return src;
  }
  private cityAmbience() {
    if (!this.ctx || !this.master) return;
    const src = this.noiseSource();
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 520;
    const gain = this.ctx.createGain(); gain.gain.value = 0.018;
    src.connect(filter); filter.connect(gain); gain.connect(this.master); src.start();
  }
  setEnabled(on: boolean) {
    this.enabled = on;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }
  updateEngine(rpm01: number, throttle: number, speed01: number, driving: boolean) {
    if (!this.ctx || !this.engineOsc || !this.engineOsc2 || !this.engineGain || !this.engineFilter || !this.noiseGain) return;
    const t = this.ctx.currentTime;
    const freq = 48 + rpm01 * 165 + throttle * 18;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.045);
    this.engineOsc2.frequency.setTargetAtTime(freq * 0.5 + 2, t, 0.045);
    this.engineFilter.frequency.setTargetAtTime(360 + rpm01 * 1250 + throttle * 350, t, 0.06);
    this.engineGain.gain.setTargetAtTime(driving ? 0.028 + throttle * 0.045 + rpm01 * 0.025 : 0, t, 0.08);
    this.noiseGain.gain.setTargetAtTime(driving ? speed01 * 0.035 : 0, t, 0.12);
  }
  private tone(freq: number, dur: number, type: OscillatorType, gainValue: number, when = 0, slideTo?: number) {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator(); const gain = this.ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(gainValue, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain); gain.connect(this.master); osc.start(t); osc.stop(t + dur + 0.05);
  }
  horn(long = false) {
    const dur = long ? 0.75 : 0.34;
    this.tone(392, dur, 'square', 0.075); this.tone(494, dur, 'square', 0.065);
  }
  indicator(on: boolean) {
    const now = performance.now();
    if (now - this.lastIndicator < 180) return;
    this.lastIndicator = now;
    this.tone(on ? 1450 : 1050, 0.045, 'square', 0.035);
  }
  door() { this.tone(115, 0.16, 'sine', 0.16, 0, 55); this.tone(720, 0.05, 'square', 0.025, 0.02); }
  cash() { this.tone(988, 0.12, 'sine', 0.07); this.tone(1319, 0.18, 'sine', 0.07, 0.09); this.tone(1760, 0.24, 'sine', 0.055, 0.19); }
  success() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.07, i * 0.1)); }
  crash(strength = 1) {
    if (!this.ctx || !this.master) return;
    const src = this.noiseSource();
    const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 900;
    const gain = this.ctx.createGain(); const t = this.ctx.currentTime;
    gain.gain.setValueAtTime(Math.min(0.32, 0.12 * strength), t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    src.connect(filter); filter.connect(gain); gain.connect(this.master); src.start(); src.stop(t + 0.4);
    this.tone(72, 0.28, 'sine', 0.18 * strength, 0, 38);
  }
  bump() { this.tone(82, 0.14, 'sine', 0.11, 0, 48); }
  ui() { this.tone(740, 0.07, 'triangle', 0.045); }
  toggleRadio() {
    this.init();
    this.radioOn = !this.radioOn;
    if (!this.radioOn) { if (this.radioTimer) window.clearInterval(this.radioTimer); return false; }
    const scale = [293.66, 311.13, 370, 392, 440, 466.16, 554.37, 587.33];
    const pattern = [0, 2, 4, 3, 4, 6, 4, 2, 1, 2, 4, 5, 4, 3, 2, 0];
    const playStep = () => {
      if (!this.radioOn) return;
      const note = scale[pattern[this.radioStep % pattern.length]];
      this.tone(note, 0.34, 'triangle', 0.045);
      this.tone(note * 2, 0.16, 'sine', 0.016);
      if (this.radioStep % 4 === 0) this.tone(82, 0.18, 'sine', 0.09, 0, 48);
      if (this.radioStep % 4 === 2) this.tone(190, 0.07, 'square', 0.018);
      this.radioStep++;
    };
    playStep();
    this.radioTimer = window.setInterval(playStep, 285);
    return true;
  }
  pickup() { this.tone(660, 0.12, 'triangle', 0.06); this.tone(880, 0.16, 'triangle', 0.06, 0.09); }
}
