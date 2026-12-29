/**
 * 100% procedural Web Audio API synthesizer for paraglider variometer-altimeter chirps
 * (responding to ridge lift & thermal climbs) and dynamic airflow wind.
 */
export class VarioAudioEngine {
  private ctx: AudioContext | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private enabled = true;
  private paused = false;
  private nextBeepTime = 0;
  private nextSinkTime = 0;

  public setEnabled(enable: boolean): void {
    this.enabled = enable;
    if (enable) {
      this.ensureInitialized();
      this.syncContextState();
      if (this.windGain && this.ctx) {
        this.windGain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 0.15);
      }
    } else if (this.windGain && this.ctx) {
      this.windGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    }
  }

  /**
   * Unlocks and resumes Web Audio on the first user gesture (keydown/pointerdown).
   */
  public unlock(): void {
    if (!this.enabled) return;
    this.ensureInitialized();
    this.syncContextState();
  }

  /**
   * Freezes every sound (beeps and wind) while the flight is paused. Suspending the
   * context also stops its clock, so the beep rhythm picks up where it left off.
   */
  public setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.syncContextState();
  }

  private syncContextState(): void {
    if (!this.ctx) return;
    // ctx.state updates asynchronously, so don't gate on it: a quick pause/resume
    // would otherwise see a stale state and leave the audio stuck.
    if (this.paused) {
      void this.ctx.suspend();
    } else if (this.enabled) {
      void this.ctx.resume();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isContextRunning(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  private ensureInitialized(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Create looping procedural pink-ish wind noise buffer
    const bufferSize = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.12;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.value = 0;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();

    this.windFilter = filter;
    this.windGain = gain;
  }

  public update(
    airspeedMs: number,
    varioMs: number,
    landed: boolean,
    ambientWindMs = 3.5
  ): void {
    if (!this.enabled || this.paused || !this.ctx || !this.windGain || !this.windFilter) {
      return;
    }
    if (this.ctx.state !== 'running') {
      return;
    }

    const now = this.ctx.currentTime;
    const effectiveAir = airspeedMs + ambientWindMs * 0.35;
    const speedNorm = Math.min(1, Math.max(0, (effectiveAir - 5) / 14));
    const targetGain = landed ? 0.004 : 0.022 + speedNorm * 0.07;
    const targetFreq = landed ? 175 : 230 + speedNorm * 640;

    this.windGain.gain.setTargetAtTime(targetGain, now, 0.12);
    this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.12);

    // Climb variometer beep (triggers on both ridge lift & thermals whenever vario > +0.15 m/s)
    if (!landed && varioMs > 0.15 && now >= this.nextBeepTime) {
      const climbFactor = Math.min(1, (varioMs - 0.15) / 4.2);
      const freq = 580 + climbFactor * 780;
      const beepDur = 0.125 - climbFactor * 0.055;
      const interval = 0.52 - climbFactor * 0.37;

      const osc = this.ctx.createOscillator();
      const harm = this.ctx.createOscillator();
      const beepGain = this.ctx.createGain();
      const harmGain = this.ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.07, now + beepDur);

      harm.type = 'triangle';
      harm.frequency.setValueAtTime(freq * 2, now);
      harm.frequency.exponentialRampToValueAtTime(freq * 2.1, now + beepDur);

      beepGain.gain.setValueAtTime(0.001, now);
      beepGain.gain.exponentialRampToValueAtTime(0.085, now + 0.012);
      beepGain.gain.exponentialRampToValueAtTime(0.001, now + beepDur);

      harmGain.gain.setValueAtTime(0.0005, now);
      harmGain.gain.exponentialRampToValueAtTime(0.014, now + 0.012);
      harmGain.gain.exponentialRampToValueAtTime(0.0005, now + beepDur);

      osc.connect(beepGain);
      harm.connect(harmGain);
      beepGain.connect(this.ctx.destination);
      harmGain.connect(this.ctx.destination);

      osc.start(now);
      harm.start(now);
      osc.stop(now + beepDur + 0.015);
      harm.stop(now + beepDur + 0.015);

      this.nextBeepTime = now + interval;
    } else if (!landed && varioMs < -2.3 && now >= this.nextSinkTime) {
      // Gentle low-pitch sink tone for strong descent
      const osc = this.ctx.createOscillator();
      const sinkGain = this.ctx.createGain();
      const sinkDur = 0.16;
      const sinkFactor = Math.min(1, (-2.3 - varioMs) / 2.5);
      const sinkFreq = 250 - sinkFactor * 45;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(sinkFreq, now);
      osc.frequency.linearRampToValueAtTime(sinkFreq * 0.94, now + sinkDur);

      sinkGain.gain.setValueAtTime(0.001, now);
      sinkGain.gain.exponentialRampToValueAtTime(0.032, now + 0.02);
      sinkGain.gain.exponentialRampToValueAtTime(0.001, now + sinkDur);

      osc.connect(sinkGain);
      sinkGain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + sinkDur + 0.01);

      this.nextSinkTime = now + 0.95;
    }
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.windGain = null;
      this.windFilter = null;
    }
  }
}
