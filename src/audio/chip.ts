/**
 * The Sound Chip, heard. A running machine reports every write to a sound chip as an event
 * (note, control byte, simulated time); this plays them through the same AudioContext and
 * volume as the sound effects, one voice per chip, the way a one-channel 8-bit sound chip
 * would: square, triangle, a thin pulse or noise, at four loudness levels, optionally
 * plucked (fading out by itself).
 */
import { TICKS_PER_SECOND, noteHz, type SoundEvent } from '../engine';
import { sfx } from './sfx';

/** How far ahead notes are scheduled, so a frame's notes keep their rhythm. */
const LATENCY = 0.06;
/** The most a frame's notes are spread over (frames arrive about this often). */
const SPREAD = 0.25;
/** Gain for each quietness setting (CTRL bits 2–3). */
const LOUDNESS = [0.3, 0.18, 0.1, 0.05];
/** How long a plucked note takes to fade away. */
const PLUCK = 0.35;
/** Notes per frame beyond this can't be heard apart anyway: only the latest are played. */
const MAX_PER_FRAME = 32;

type Wave = 'square' | 'triangle' | 'pulse' | 'noise';
const WAVES: Wave[] = ['square', 'triangle', 'pulse', 'noise'];

interface Voice {
  gain: GainNode;
  src: OscillatorNode | AudioBufferSourceNode | null;
  wave: Wave | null;
}

export class ChipPlayer {
  private voices = new Map<string, Voice>();
  private pulse: PeriodicWave | null = null;
  private noise: AudioBuffer | null = null;

  /**
   * Play one frame's sound events. `speed` is simulated seconds per real second (0 means
   * as fast as possible, where a frame's notes all land together).
   */
  play(events: readonly SoundEvent[], speed: number): void {
    const ctx = sfx.context();
    if (!ctx || ctx.state !== 'running' || !events.length) return;
    if (!sfx.isEnabled) return this.silence();
    if (events.length > MAX_PER_FRAME) events = events.slice(-MAX_PER_FRAME);
    const start = ctx.currentTime + LATENCY;
    const first = events[0]!.time;
    for (const e of events) {
      const dt = speed > 0 ? (e.time - first) / TICKS_PER_SECOND / speed : 0;
      this.set(ctx, e.part, e.note, e.ctrl, start + Math.min(SPREAD, Math.max(0, dt)));
    }
  }

  /** Set one chip's voice now (after a pause, say). */
  hold(part: string, note: number, ctrl: number): void {
    const ctx = sfx.context();
    if (!ctx || ctx.state !== 'running') return;
    this.set(ctx, part, note, ctrl, ctx.currentTime + 0.01);
  }

  /** Stop every voice (the machine paused, or sound was muted). */
  silence(): void {
    const ctx = sfx.context();
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const v of this.voices.values()) this.stop(v, t);
  }

  private set(ctx: AudioContext, part: string, note: number, ctrl: number, at: number): void {
    let v = this.voices.get(part);
    if (!v) {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(sfx.output()!);
      v = { gain, src: null, wave: null };
      this.voices.set(part, v);
    }
    if (note <= 0) {
      this.stop(v, at);
      return;
    }
    const wave = WAVES[ctrl & 3]!;
    const level = LOUDNESS[(ctrl >> 2) & 3]!;
    const hz = noteHz(note);
    // The same wave carries on (legato); a different one needs a new source.
    if (!v.src || v.wave !== wave) {
      if (v.src) this.stop(v, at);
      v.src = this.source(ctx, wave, hz, at);
      v.src.connect(v.gain);
      v.src.start(at);
      v.wave = wave;
    } else if (v.src instanceof OscillatorNode) v.src.frequency.setValueAtTime(hz, at);
    else v.src.playbackRate.setValueAtTime(noiseRate(hz), at);
    const g = v.gain.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(level, at);
    if (ctrl & 16) g.exponentialRampToValueAtTime(0.0001, at + PLUCK);
  }

  private source(
    ctx: AudioContext,
    wave: Wave,
    hz: number,
    at: number,
  ): OscillatorNode | AudioBufferSourceNode {
    if (wave === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx);
      src.loop = true;
      src.playbackRate.setValueAtTime(noiseRate(hz), at);
      return src;
    }
    const osc = ctx.createOscillator();
    if (wave === 'pulse') osc.setPeriodicWave(this.pulseWave(ctx));
    else osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    return osc;
  }

  private stop(v: Voice, at: number): void {
    v.gain.gain.cancelScheduledValues(at);
    v.gain.gain.setTargetAtTime(0, at, 0.008);
    if (v.src) {
      v.src.stop(at + 0.06);
      v.src = null;
      v.wave = null;
    }
  }

  /** A 12.5% pulse: thinner and buzzier than a square wave. */
  private pulseWave(ctx: AudioContext): PeriodicWave {
    if (this.pulse) return this.pulse;
    const n = 32;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let k = 1; k < n; k++) real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * 0.125);
    this.pulse = ctx.createPeriodicWave(real, imag);
    return this.pulse;
  }

  /** One second of 1-bit noise, like an LFSR noise channel. */
  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() < 0.5 ? -1 : 1;
    return this.noise;
  }
}

/** Higher notes play the noise faster: hissier drums. */
const noiseRate = (hz: number) => Math.min(4, Math.max(0.1, hz / 440));
