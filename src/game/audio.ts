import { CONFIG } from './config';
import type { VehicleId } from './types';

export type SoundEffect =
  | 'toolDown'
  | 'toolUp'
  | 'workTile'
  | 'harvest'
  | 'cash'
  | 'buy'
  | 'attach'
  | 'refuel'
  | 'repair'
  | 'switch'
  | 'warn'
  | 'error'
  | 'day'
  | 'goal'
  | 'cluck'
  | 'moo'
  | 'oink';

class RetroSoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineLfo: OscillatorNode | null = null;
  private engineLfoGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted: boolean;
  private unlocked = false;
  private listeners = new Set<() => void>();

  constructor() {
    let saved = false;
    try {
      saved = localStorage.getItem(CONFIG.AUDIO_MUTE_KEY) === '1';
    } catch {
      saved = false;
    }
    this.muted = saved;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(CONFIG.AUDIO_MUTE_KEY, this.muted ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (!this.muted) {
      this.unlock();
    } else {
      this.stopEngine();
    }
    this.notify();
    return this.muted;
  }

  public unlock(): void {
    if (this.muted) return;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.25;
        this.master.connect(this.ctx.destination);
        this.noiseBuf = this.buildNoiseBuffer(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.unlocked = true;
    } catch {
      // audio unavailable
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  private ensureEngineNodes(): void {
    if (!this.ctx || !this.master || this.engineOsc) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 44;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.value = 0;

    // Subtle diesel chug LFO
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 10;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.015;

    lfo.connect(lfoGain);
    lfoGain.connect(gain.gain);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);

    osc.start();
    lfo.start();

    this.engineOsc = osc;
    this.engineFilter = filter;
    this.engineGain = gain;
    this.engineLfo = lfo;
    this.engineLfoGain = lfoGain;
  }

  public updateEngine(opts: {
    active: boolean;
    vehicleId: VehicleId;
    moving: boolean;
    working: boolean;
    broken: boolean;
    hasFuel: boolean;
  }): void {
    if (
      this.muted ||
      !this.unlocked ||
      !this.ctx ||
      this.ctx.state !== 'running' ||
      !opts.active ||
      opts.broken ||
      !opts.hasFuel
    ) {
      this.stopEngine();
      return;
    }
    this.ensureEngineNodes();
    if (!this.engineOsc || !this.engineGain || !this.engineFilter || !this.engineLfo || !this.engineLfoGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const isCombine = opts.vehicleId.startsWith('combine');
    const isUrsus360 = opts.vehicleId.startsWith('ursus360');
    const isStar200 = opts.vehicleId.startsWith('star200');
    const baseFreq = isCombine ? 56 : isStar200 ? 34 : isUrsus360 ? 43 : 38;
    const freq = baseFreq + (opts.moving ? (isStar200 ? 18 : 14) : 0) + (opts.working ? 8 : 0);
    const cutoff = isCombine ? (opts.working ? 320 : 210) : isStar200 ? (opts.moving ? 260 : 130) : opts.moving ? 230 : 140;
    const targetVol = opts.working ? 0.14 : opts.moving ? 0.11 : 0.045;
    const chugHz = isCombine ? (opts.working ? 18 : 13) : isStar200 ? (opts.moving ? 16 : 7.5) : opts.moving ? 14 : 8.5;

    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.08);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.08);
    this.engineGain.gain.setTargetAtTime(targetVol, now, 0.08);
    this.engineLfo.frequency.setTargetAtTime(chugHz, now, 0.08);
    this.engineLfoGain.gain.setTargetAtTime(opts.moving ? 0.024 : 0.012, now, 0.08);
  }

  public stopEngine(): void {
    if (!this.ctx || !this.engineGain || !this.engineLfoGain) return;
    const now = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0, now, 0.04);
    this.engineLfoGain.gain.setTargetAtTime(0, now, 0.04);
  }

  private tone(
    freq: number,
    dur: number,
    type: OscillatorType = 'square',
    vol = 0.2,
    delay = 0,
    endFreq?: number,
  ): void {
    if (this.muted || !this.ctx || !this.master || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.01);
  }

  private noise(dur: number, cutoff: number, vol = 0.14, delay = 0): void {
    if (this.muted || !this.ctx || !this.master || !this.noiseBuf || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.01);
  }

  public play(fx: SoundEffect): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    switch (fx) {
      case 'toolDown':
        this.tone(180, 0.09, 'triangle', 0.22, 0, 95);
        this.noise(0.06, 650, 0.1, 0.02);
        break;
      case 'toolUp':
        this.tone(110, 0.09, 'triangle', 0.2, 0, 210);
        break;
      case 'workTile':
        this.noise(0.055, 520, 0.09, 0);
        this.tone(92, 0.04, 'triangle', 0.08, 0, 70);
        break;
      case 'harvest':
        this.noise(0.06, 1200, 0.08, 0);
        this.tone(523.25, 0.07, 'square', 0.09, 0.02);
        break;
      case 'cash':
        this.tone(784, 0.07, 'square', 0.14, 0);
        this.tone(1046.5, 0.14, 'square', 0.16, 0.07);
        break;
      case 'buy':
        this.tone(523.25, 0.06, 'square', 0.13, 0);
        this.tone(659.25, 0.1, 'square', 0.14, 0.06);
        break;
      case 'attach':
        this.tone(140, 0.07, 'square', 0.16, 0, 80);
        this.tone(240, 0.06, 'triangle', 0.18, 0.06);
        break;
      case 'refuel':
        this.tone(240, 0.06, 'sine', 0.15, 0, 320);
        this.tone(300, 0.06, 'sine', 0.15, 0.08, 420);
        this.tone(380, 0.08, 'sine', 0.14, 0.16, 510);
        break;
      case 'repair':
        this.tone(420, 0.04, 'square', 0.12, 0);
        this.tone(520, 0.04, 'square', 0.12, 0.07);
        this.tone(640, 0.07, 'square', 0.14, 0.14);
        break;
      case 'switch':
        this.tone(130, 0.07, 'sawtooth', 0.14, 0, 190);
        break;
      case 'warn':
        this.tone(440, 0.09, 'square', 0.13, 0);
        this.tone(349.23, 0.11, 'square', 0.13, 0.1);
        break;
      case 'error':
        this.tone(190, 0.14, 'sawtooth', 0.18, 0, 110);
        this.tone(140, 0.18, 'sawtooth', 0.18, 0.12, 85);
        break;
      case 'day':
        this.tone(440, 0.08, 'triangle', 0.14, 0);
        this.tone(554.37, 0.08, 'triangle', 0.14, 0.08);
        this.tone(659.25, 0.14, 'triangle', 0.16, 0.16);
        break;
      case 'goal':
        this.tone(523.25, 0.09, 'square', 0.15, 0);
        this.tone(659.25, 0.09, 'square', 0.15, 0.09);
        this.tone(783.99, 0.09, 'square', 0.15, 0.18);
        this.tone(1046.5, 0.22, 'square', 0.18, 0.27);
        break;
      case 'cluck':
        this.tone(720, 0.045, 'triangle', 0.14, 0, 520);
        this.tone(840, 0.045, 'triangle', 0.15, 0.06, 560);
        this.tone(680, 0.06, 'triangle', 0.13, 0.12, 460);
        break;
      case 'moo': {
        if (!this.master) break;
        const t0 = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const g = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(145, t0);
        osc.frequency.linearRampToValueAtTime(158, t0 + 0.14);
        osc.frequency.exponentialRampToValueAtTime(110, t0 + 0.48);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(340, t0);
        filter.Q.value = 1.4;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.16, t0 + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
        osc.connect(filter);
        filter.connect(g);
        g.connect(this.master);
        osc.start(t0);
        osc.stop(t0 + 0.52);
        break;
      }
      case 'oink':
        this.tone(210, 0.06, 'sawtooth', 0.14, 0, 140);
        this.tone(240, 0.07, 'sawtooth', 0.15, 0.09, 160);
        break;
    }
  }
}

export const soundEngine = new RetroSoundEngine();
