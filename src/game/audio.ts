import type { FrequencyBand } from './rules.ts';

export class TacticalAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private carrierOsc: OscillatorNode | null = null;
  private carrierSubOsc: OscillatorNode | null = null;
  private carrierGain: GainNode | null = null;
  private muted = false;
  private lastTickAt = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(next ? 0 : 0.32, this.ctx.currentTime, 0.04);
    }
    if (next) {
      this.stopCarrier();
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.32;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public updateCarrier(active: boolean, band: FrequencyBand, lockRatio: number): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      this.stopCarrier();
      return;
    }
    if (!active) {
      if (this.carrierGain) {
        this.carrierGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      }
      return;
    }

    const now = this.ctx.currentTime;
    if (!this.carrierOsc || !this.carrierSubOsc || !this.carrierGain) {
      this.carrierGain = this.ctx.createGain();
      this.carrierGain.gain.value = 0.0001;
      this.carrierGain.connect(this.masterGain);

      this.carrierOsc = this.ctx.createOscillator();
      this.carrierOsc.type = 'sawtooth';
      this.carrierOsc.connect(this.carrierGain);
      this.carrierOsc.start(now);

      this.carrierSubOsc = this.ctx.createOscillator();
      this.carrierSubOsc.type = 'triangle';
      this.carrierSubOsc.connect(this.carrierGain);
      this.carrierSubOsc.start(now);
    }

    const baseHz = band === '2.4GHz' ? 148 : band === '5.8GHz' ? 196 : 112;
    const lockLift = lockRatio * 145;
    this.carrierOsc.frequency.setTargetAtTime(baseHz + lockLift, now, 0.03);
    this.carrierSubOsc.frequency.setTargetAtTime((baseHz + lockLift) * 0.5, now, 0.03);
    this.carrierGain.gain.setTargetAtTime(0.055 + lockRatio * 0.06, now, 0.04);
  }

  public stopCarrier(): void {
    if (this.carrierGain && this.ctx) {
      this.carrierGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.03);
    }
  }

  public playLockPulse(progress: number): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const minGap = Math.max(0.07, 0.24 - progress * 0.16);
    if (now - this.lastTickAt < minGap) return;
    this.lastTickAt = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const freq = 640 + progress * 680;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.16, now + 0.045);

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playBandSwitch(band: FrequencyBand): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    const pitch = band === '2.4GHz' ? 520 : band === '5.8GHz' ? 680 : 410;
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.25, now + 0.06);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playTakedown(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // EMP drop sweep
    const emp = this.ctx.createOscillator();
    const empGain = this.ctx.createGain();
    emp.type = 'sawtooth';
    emp.frequency.setValueAtTime(860, now);
    emp.frequency.exponentialRampToValueAtTime(74, now + 0.36);
    empGain.gain.setValueAtTime(0.22, now);
    empGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    emp.connect(empGain);
    empGain.connect(this.masterGain);
    emp.start(now);
    emp.stop(now + 0.4);

    // Confirmation chime
    const chime = this.ctx.createOscillator();
    const chimeGain = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(1046, now + 0.04);
    chime.frequency.setValueAtTime(1318, now + 0.1);
    chimeGain.gain.setValueAtTime(0.11, now + 0.04);
    chimeGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    chime.connect(chimeGain);
    chimeGain.connect(this.masterGain);
    chime.start(now + 0.04);
    chime.stop(now + 0.25);
  }

  public playOverheat(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.linearRampToValueAtTime(140, now + 0.35);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playBreachAlert(): void {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const start = now + i * 0.14;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, start);
      osc.frequency.linearRampToValueAtTime(260, start + 0.11);
      gain.gain.setValueAtTime(0.14, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.13);
    }
  }
}
