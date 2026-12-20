import { midiToHz } from "../music/notes";
import { NoteEmitter, type NoteInput } from "./NoteInput";

/**
 * Expectation-conditioned polyphonic note detection from a microphone.
 *
 * The standard approach to "which keys are being played" is blind polyphonic
 * transcription over all 88 notes — a genuine research problem. We sidestep it:
 * a lesson always knows which notes it is expecting, so we only ever score a
 * handful of hypotheses. That turns an open-set problem into a closed-set one,
 * which an FFT and some harmonic bookkeeping handle comfortably.
 *
 * Per frame:
 *   1. Grab a linear magnitude spectrum from an AnalyserNode.
 *   2. Track a slow per-bin noise floor so room tone doesn't count as signal.
 *   3. Score each candidate note by summing energy at its harmonics, with a
 *      search window that widens per harmonic to absorb piano inharmonicity
 *      (real strings run progressively sharp — f_h ≈ h·f0·√(1 + B·h²)).
 *   4. Iteratively accept the strongest candidate and subtract its harmonic
 *      series from the working spectrum. This is what kills octave errors: a
 *      C4 makes C5 look loud until you remove C4's contribution.
 *   5. Apply hysteresis + a minimum duration so notes don't flutter.
 *
 * Spectral flux runs alongside as an onset signal, which lets a repeated note
 * re-trigger while the previous one is still ringing under the sustain pedal.
 */

export interface MicInputOptions {
  /** dB above the running noise floor before a bin counts as energy. */
  binFloorDb?: number;
  /** Score needed to turn a note on. Raise if the room is noisy. */
  onThreshold?: number;
  /** Score below which a sounding note turns off. Must be < onThreshold. */
  offThreshold?: number;
  /** Notes shorter than this are treated as flutter and suppressed (ms). */
  minNoteMs?: number;
  /** Most simultaneous notes to resolve. Chords beyond this are truncated. */
  maxPolyphony?: number;
  /** Harmonics summed per candidate. */
  harmonics?: number;
  /** Harmonics removed once a note is accepted. More than are scored: a bass
   *  string's 9th and 12th partials are still loud enough to read as notes. */
  subtractHarmonics?: number;
  /**
   * Score needed for a note the lesson is *not* expecting.
   *
   * Expectation is treated as a prior, not a filter: every note in the scan
   * range is always evaluated, but a note we were primed for only has to clear
   * `onThreshold`, while anything else has to clear this higher bar. That way
   * a wrong note still shows up in red instead of vanishing, without the
   * whole keyboard flickering on room noise.
   */
  coldThreshold?: number;
  /**
   * Consecutive frames a note must clear its threshold before it turns on.
   * The first frame of a hammer strike is broadband noise and a smeared
   * window; it nominates a handful of phantom notes that are gone a frame
   * later. One frame of patience (~16 ms) is cheaper than a red key.
   */
  confirmFrames?: number;
  /** Lowest note scanned. Below ~C2 an 8192-point FFT can't resolve reliably. */
  scanLo?: number;
  /** Highest note scanned. */
  scanHi?: number;
}

interface VoiceState {
  on: boolean;
  since: number;
  score: number;
  peak: number;
  /** Consecutive frames over the on-threshold while off. */
  armed: number;
  /** Until this time, note-on needs extra confirmation: a note below it
   *  just released, and its tail still rings at this partial. */
  shadowUntil: number;
}

const DEFAULTS: Required<MicInputOptions> = {
  binFloorDb: 8,
  onThreshold: 0.32,
  offThreshold: 0.16,
  minNoteMs: 45,
  maxPolyphony: 10,
  harmonics: 8,
  subtractHarmonics: 16,
  coldThreshold: 0.46,
  confirmFrames: 3,
  scanLo: 36, // C2
  scanHi: 96, // C7
};

export class MicInput implements NoteInput {
  readonly name = "Microphone";

  private opts: Required<MicInputOptions>;
  private emitter = new NoteEmitter();

  private ctx: AudioContext | null = null;
  /** False when a test handed us its own context — then it's theirs to close. */
  private ownsCtx = true;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;

  private freqDb = new Float32Array(0);
  private mag = new Float32Array(0); // linear magnitude, this frame
  private work = new Float32Array(0); // scratch for harmonic subtraction
  private floor = new Float32Array(0); // slow per-bin noise floor, dB
  private prevMag = new Float32Array(0); // for spectral flux

  /** Every note evaluated each frame — the full scan range, built once. */
  private candidates: number[] = [];
  /** Notes the lesson is expecting, which get the lower threshold. */
  private primed = new Set<number>();
  /**
   * Notes that own a genuine spectral peak this frame, with the peak's offset
   * from equal temperament in cents. Rebuilt every frame from the raw spectrum
   * before any subtraction, so a louder neighbour's skirt can't nominate a
   * note that was never struck.
   */
  private eligible = new Map<number, number>();
  /** Multiplies both thresholds. <1 is more sensitive. */
  private sensitivity = 1;
  private voices = new Map<number, VoiceState>();
  private raf = 0;
  private running = false;

  /** Smoothed spectral flux and its running average, for onset detection. */
  private flux = 0;
  private fluxAvg = 0;

  /** Most recent input level, 0..1. Drives the level meter in the UI. */
  level = 0;

  /** What the last frame saw, for the listening room's readout. */
  debug = {
    peakDb: -120,
    eligible: 0,
    top: [] as Array<{ midi: number; raw: number; score: number }>,
    sounding: [] as number[],
    frameMs: 0,
    sampleRate: 0,
  };
  private source: AudioNode | null = null;

  constructor(options: MicInputOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
    for (let m = this.opts.scanLo; m <= this.opts.scanHi; m++) {
      this.candidates.push(m);
    }
  }

  /**
   * 0.5 = twice as eager, 2 = twice as strict. Rooms and pianos differ enough
   * that this needs to be a user-facing control, not a constant.
   */
  setSensitivity(value: number): void {
    this.sensitivity = Math.max(0.25, Math.min(3, value));
  }

  /**
   * @param testSource Feed the detector from an existing node instead of the
   *   microphone. Only used to test the DSP against synthesised tones, where
   *   the correct answer is known — getUserMedia can't be driven from a test.
   */
  async start(testSource?: AudioNode): Promise<void> {
    if (this.running) return;

    let source: AudioNode;

    if (testSource) {
      this.ctx = testSource.context as AudioContext;
      this.ownsCtx = false;
      source = testSource;
    } else {
      // Every one of these processing flags is destructive to music. Browsers
      // enable them by default because they assume speech; they will gate,
      // duck and pump a piano into uselessness.
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });

      this.ctx = new AudioContext();
      this.ownsCtx = true;
      if (this.ctx.state === "suspended") await this.ctx.resume();
      source = this.ctx.createMediaStreamSource(this.stream);
    }

    this.source = source;
    const analyser = this.ctx.createAnalyser();
    // 8192 @ 48kHz gives ~5.9 Hz bins over a ~170 ms window. Too coarse to
    // separate low fundamentals directly, but harmonic summing resolves them:
    // the gap between adjacent notes' 6th harmonics is six times wider.
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0; // we do our own smoothing
    analyser.minDecibels = -110;
    analyser.maxDecibels = -10;
    source.connect(analyser);

    this.analyser = analyser;

    const bins = analyser.frequencyBinCount;
    this.freqDb = new Float32Array(bins);
    this.mag = new Float32Array(bins);
    this.work = new Float32Array(bins);
    this.prevMag = new Float32Array(bins);
    this.floor = new Float32Array(bins).fill(-100);

    this.running = true;
    this.tick();
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    for (const [midi, v] of this.voices) {
      if (v.on) this.emitter.emitOff({ midi, velocity: 0, time: now() });
    }
    this.voices.clear();
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ownsCtx) void this.ctx?.close();
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }

  onNoteOn(cb: Parameters<NoteInput["onNoteOn"]>[0]) {
    this.emitter.onNoteOn(cb);
  }
  onNoteOff(cb: Parameters<NoteInput["onNoteOff"]>[0]) {
    this.emitter.onNoteOff(cb);
  }

  /**
   * Record the raw input for a few seconds as 16-bit mono WAV, so a detector
   * run can be replayed offline on the learner's own piano and room.
   */
  record(seconds = 8): Promise<Blob> {
    return new Promise((resolve, reject) => {
      if (!this.ctx || !this.source) return reject(new Error("not listening"));
      const ctx = this.ctx;
      const tap = ctx.createScriptProcessor(4096, 1, 1);
      const chunks: Float32Array[] = [];
      let frames = 0;
      const want = Math.round(seconds * ctx.sampleRate);
      tap.onaudioprocess = (e) => {
        const data = e.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
        frames += data.length;
        if (frames >= want) {
          tap.disconnect();
          this.source?.disconnect(tap);
          resolve(encodeWav(chunks, ctx.sampleRate));
        }
      };
      this.source.connect(tap);
      // A processor node needs a destination to run; a silent gain keeps it quiet.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      tap.connect(mute);
      mute.connect(ctx.destination);
    });
  }

  setExpectation(midiNotes: number[]): void {
    // A semitone either side too — the most common near-miss is a neighbour,
    // and being primed for it makes that feedback prompt rather than delayed.
    this.primed = new Set<number>();
    for (const m of midiNotes) {
      this.primed.add(m - 1);
      this.primed.add(m);
      this.primed.add(m + 1);
    }
  }

  // -- analysis loop -------------------------------------------------------

  private tick = () => {
    if (!this.running || !this.analyser || !this.ctx) return;
    this.raf = requestAnimationFrame(this.tick);

    const analyser = this.analyser;
    analyser.getFloatFrequencyData(this.freqDb);

    const bins = this.freqDb.length;
    const nyquist = this.ctx.sampleRate / 2;
    const binHz = nyquist / bins;
    const t = now();

    // 1. Noise floor: rises fast toward quiet, falls slowly. A bin that is
    //    persistently loud eventually becomes "floor" and stops counting,
    //    which is what we want for fan hum and hiss.
    let sum = 0;
    for (let i = 0; i < bins; i++) {
      const db = this.freqDb[i];
      const f = this.floor[i];
      this.floor[i] = db < f ? f + (db - f) * 0.25 : f + 0.0015;

      const over = db - this.floor[i] - this.opts.binFloorDb;
      const linear = over > 0 ? Math.pow(10, db / 20) : 0;
      this.mag[i] = linear;
      sum += linear;
    }
    this.level = Math.min(1, sum * 40);

    // 2. Spectral flux — total positive change since last frame. A percussive
    //    piano attack produces a sharp spike here even mid-sustain.
    let flux = 0;
    for (let i = 0; i < bins; i++) {
      const d = this.mag[i] - this.prevMag[i];
      if (d > 0) flux += d;
      this.prevMag[i] = this.mag[i];
    }
    this.flux = this.flux * 0.6 + flux * 0.4;
    this.fluxAvg = this.fluxAvg * 0.98 + this.flux * 0.02;
    const isOnset = this.flux > this.fluxAvg * 2.2 && this.flux > 1e-4;

    this.findPeaks(binHz, bins);
    const frameStart = performance.now();
    let peakDb = -120;
    for (let i = 1; i < bins; i++) if (this.freqDb[i] > peakDb) peakDb = this.freqDb[i];

    // 3+4. Iterative peeling. Score every candidate, accept the best, remove
    //      its harmonics from the spectrum, repeat. Without the subtraction
    //      step a strong low note lights up every octave above it.
    this.work.set(this.mag);
    const detected = new Map<number, number>();
    const candidates = this.candidates;
    const offT = this.opts.offThreshold * this.sensitivity;

    // Dynamic-range gate. Scores saturate at normal playing levels, so on
    // their own they can't tell a note from the residue left after another
    // note's partials are removed. The unscaled harmonic sum can: anything
    // under ~16 dB below the loudest note this frame is residue, not a note.
    let loudest = 0;

    for (let iter = 0; iter < this.opts.maxPolyphony; iter++) {
      let bestMidi = -1;
      let bestScore = 0;
      let bestRaw = 0;

      for (const midi of candidates) {
        if (detected.has(midi)) continue;
        const raw = this.harmonicSum(midi, binHz, bins);
        if (loudest > 0 && raw < loudest * 0.16) continue;
        if (raw > bestRaw && this.isPartialOfLowerNote(midi, raw, binHz, bins)) continue;
        // Rank on the unscaled sum: scores saturate, and a tie broken by
        // scan order picks the neighbour below a loud note before the note.
        if (raw > bestRaw) {
          bestScore = this.scoreFrom(raw, loudest);
          bestRaw = raw;
          bestMidi = midi;
        }
      }

      if (bestMidi < 0 || bestScore < offT) break;
      if (iter === 0) loudest = bestRaw;
      detected.set(bestMidi, bestScore);
      this.subtractHarmonics(bestMidi, binHz, bins);
    }

    // Readout for the listening room: the strongest candidates this frame,
    // whether or not they cleared the bar.
    {
      const top: Array<{ midi: number; raw: number; score: number }> = [];
      for (const midi of this.eligible.keys()) {
        const raw = this.harmonicSum(midi, binHz, bins);
        if (raw > 0) top.push({ midi, raw, score: this.scoreFrom(raw, loudest) });
      }
      top.sort((a, b) => b.raw - a.raw);
      this.debug = {
        peakDb,
        eligible: this.eligible.size,
        top: top.slice(0, 5),
        sounding: [...detected.keys()],
        frameMs: performance.now() - frameStart,
        sampleRate: this.ctx.sampleRate,
      };
    }

    // 5. Hysteresis and minimum duration.
    for (const midi of candidates) {
      const score = detected.get(midi) ?? 0;
      let v = this.voices.get(midi);
      if (!v) {
        v = { on: false, since: 0, score: 0, peak: 0, armed: 0, shadowUntil: 0 };
        this.voices.set(midi, v);
      }
      v.score = v.score * 0.5 + score * 0.5; // light temporal smoothing

      // The prior: a note the lesson asked for is easier to believe than one
      // it didn't. Both are always evaluated.
      const onT =
        (this.primed.has(midi)
          ? this.opts.onThreshold
          : this.opts.coldThreshold) * this.sensitivity;

      if (!v.on) {
        v.armed = score >= onT ? v.armed + 1 : 0;
        const need = t < v.shadowUntil ? this.opts.confirmFrames * 3 : this.opts.confirmFrames;
        if (v.armed >= need) {
          v.on = true;
          v.armed = 0;
          v.since = t;
          v.peak = v.score;
          this.emitter.emitOn({
            midi,
            velocity: clamp01(v.score),
            time: t,
          });
        }
      } else {
        v.peak = Math.max(v.peak, v.score);
        const held = t - v.since;

        // A fresh onset on an already-sounding note means it was struck
        // again. Re-fire so repeated notes under the pedal still register.
        if (isOnset && held > this.opts.minNoteMs * 2 && v.score > v.peak * 0.8) {
          v.since = t;
          this.emitter.emitOn({ midi, velocity: clamp01(v.score), time: t });
        }

        if (v.score < offT && held > this.opts.minNoteMs) {
          v.on = false;
          v.peak = 0;
          this.emitter.emitOff({ midi, velocity: 0, time: t });
          this.shadowPartials(midi, t);
        }
      }
    }
  };

  /**
   * After a note releases, the analysis window still holds its tail for
   * ~170 ms while its fundamental has already dropped under the gate, so its
   * partials briefly look like fresh notes. Ask them for more confirmation.
   */
  private shadowPartials(midi: number, t: number): void {
    const f = midiToHz(midi);
    for (let h = 2; h <= 6; h++) {
      const upper = Math.round(69 + 12 * Math.log2((f * h) / 440));
      if (upper > this.opts.scanHi) break;
      const v = this.voices.get(upper);
      if (v && !v.on) v.shadowUntil = t + 200;
    }
  }

  /**
   * Is this candidate better explained as a partial of a note below it?
   *
   * During the first frames of a strike the fundamental of a bass note is
   * often not yet a clean peak while its louder partials already are, so the
   * partials would be accepted as notes a few frames before the real note
   * arrives and evicts them. If a note at f/2 … f/6 has energy at its own
   * fundamental and a larger harmonic sum, this candidate waits: once that
   * lower note is accepted and subtracted, whatever is left here is judged
   * on its own.
   */
  private isPartialOfLowerNote(
    midi: number,
    raw: number,
    binHz: number,
    bins: number,
  ): boolean {
    const f = midiToHz(midi);
    const ownPeak = this.windowPeak(f, binHz, bins);
    for (let d = 2; d <= 6; d++) {
      const lower = Math.round(69 + 12 * Math.log2(f / d / 440));
      if (lower < this.opts.scanLo) break;
      const lowerPeak = this.windowPeak(midiToHz(lower), binHz, bins);
      if (lowerPeak < ownPeak * 0.2) continue;
      if (this.harmonicSum(lower, binHz, bins, false) > raw) return true;
    }
    return false;
  }

  /**
   * Confidence 0..1 from a harmonic sum. Absolute at first — the loudest note
   * in a frame has nothing to be relative to — then relative: a note at half
   * the loudest counts fully. Without the relative term a chord note whose
   * partials all coincide with the bass (G4 over G2) is left with only its
   * fundamental and never clears an absolute bar, however clearly it rings.
   */
  private scoreFrom(raw: number, loudest: number): number {
    const absolute = Math.min(1, raw * 220);
    if (loudest <= 0) return absolute;
    return Math.max(absolute, Math.min(1, raw / (loudest * 0.5)));
  }

  /**
   * Weighted mean of one note's partials in the working spectrum, unscaled.
   * Harmonic h is searched over a window that widens with h, both because
   * bins are absolute-width and because piano partials stretch sharp.
   */
  private harmonicSum(
    midi: number,
    binHz: number,
    bins: number,
    requireEligible = true,
  ): number {
    const f0 = midiToHz(midi);

    // The fundamental has to be a real spectral peak that sits nearest *this*
    // note, not the skirt of a louder neighbour. A loud C4 leaks into the B3
    // and C♯4 bins through the analysis window; both would otherwise score on
    // borrowed energy.
    if (requireEligible && !this.eligible.has(midi)) return 0;
    const f0Peak = this.windowPeak(f0, binHz, bins);
    if (f0Peak <= 0) return 0;

    // Harmonic sum, with each partial capped relative to the fundamental.
    // Without the cap a note scores well on partials that belong to another
    // note a fifth or an octave away; with it, a note with no fundamental of
    // its own can't be carried by anyone else's harmonics.
    const cap = f0Peak * 3;
    let score = 0;
    let weightSum = 0;

    for (let h = 1; h <= this.opts.harmonics; h++) {
      const f = f0 * h;
      if (f >= binHz * bins) break;
      const peak = Math.min(cap, this.windowPeak(f, binHz, bins));
      const w = 1 / h; // upper partials are quieter and less reliable
      score += peak * w;
      weightSum += w;
    }

    if (weightSum === 0) return 0;
    return score / weightSum;
  }

  /**
   * Pick local maxima from the raw spectrum, refine each to sub-bin accuracy
   * with a parabolic fit over its neighbours, and assign it to the nearest
   * note. At F2 adjacent notes are 0.85 bins apart, so the refinement is what
   * makes the low register resolvable at all.
   */
  private findPeaks(binHz: number, bins: number): void {
    this.eligible.clear();
    const m = this.mag;
    for (let i = 2; i < bins - 2; i++) {
      const y = m[i];
      if (y <= 0 || y < m[i - 1] || y < m[i + 1]) continue;
      if (y === m[i - 1] && y === m[i + 1]) continue;
      // Parabolic interpolation on the dB spectrum: the vertex of the parabola
      // through the three bins around the peak is the true frequency. The raw
      // dB values are used, not the floor-gated magnitudes — a gated neighbour
      // reads as zero and throws the vertex off by half a bin, which at F2 is
      // most of a semitone.
      const a = this.freqDb[i - 1];
      const b = this.freqDb[i];
      const c = this.freqDb[i + 1];
      const denom = a - 2 * b + c;
      let delta = denom === 0 ? 0 : (0.5 * (a - c)) / denom;
      // getFloatFrequencyData reports -Infinity for empty bins.
      if (!Number.isFinite(delta) || Math.abs(delta) > 1) delta = 0;
      const hz = (i + delta) * binHz;
      if (hz <= 0) continue;
      const exact = 69 + 12 * Math.log2(hz / 440);
      const midi = Math.round(exact);
      if (midi < this.opts.scanLo || midi > this.opts.scanHi) continue;
      const cents = (exact - midi) * 100;
      // Sidelobes and noise land between notes; a struck string lands on one.
      // ±40c still admits a piano that hasn't been tuned in a while.
      if (Math.abs(cents) > 40) continue;
      // Keep the louder peak if two land on the same note.
      const prev = this.eligible.get(midi);
      if (prev === undefined || Math.abs(cents) < Math.abs(prev)) {
        this.eligible.set(midi, cents);
      }
    }
  }

  /** Offset from equal temperament of the note's detected peak, in cents, or
   *  null if the note is not currently sounding. Feeds the tuner display. */
  cents(midi: number): number | null {
    const v = this.voices.get(midi);
    if (!v?.on) return null;
    return this.eligible.get(midi) ?? null;
  }

  /** Bins searched either side of a partial: widens with frequency so piano
   *  inharmonicity (partials running sharp) stays inside the window. */
  private halfWindow(f: number, binHz: number): number {
    return Math.max(1, Math.round((f * 0.03) / binHz));
  }

  /** Strongest bin in the search window around `f`, in the working spectrum. */
  private windowPeak(f: number, binHz: number, bins: number): number {
    const center = f / binHz;
    const halfWindow = this.halfWindow(f, binHz);
    const lo = Math.max(0, Math.floor(center - halfWindow));
    const hi = Math.min(bins - 1, Math.ceil(center + halfWindow));
    let peak = 0;
    for (let i = lo; i <= hi; i++) peak = Math.max(peak, this.work[i]);
    return peak;
  }

  /**
   * Remove one accepted note's harmonic series from the working spectrum.
   *
   * Two regimes, chosen per partial by the expectation prior:
   *  - If the lesson is expecting a note that sits on this partial (an octave
   *    or a fifth above), remove only what a struck string would put there
   *    (about 1/h of the fundamental, with margin) and let the rest stand as
   *    that note's own fundamental. A flat cut erased C4 whenever C3 was
   *    played with it.
   *  - Otherwise cut hard. A bass note's 2nd partial is often louder than its
   *    fundamental, and left standing it reads as a phantom octave — a red
   *    "wrong note" on every single correct note, which is the worst feedback
   *    the app can give.
   */
  private subtractHarmonics(midi: number, binHz: number, bins: number): void {
    const f0 = midiToHz(midi);
    const f0Peak = this.windowPeak(f0, binHz, bins);
    for (let h = 1; h <= this.opts.subtractHarmonics; h++) {
      const f = f0 * h;
      if (f >= binHz * bins) break;
      const center = f / binHz;
      const halfWindow = this.halfWindow(f, binHz);
      const lo = Math.max(0, Math.floor(center - halfWindow));
      const hi = Math.min(bins - 1, Math.ceil(center + halfWindow));
      const partialNote = Math.round(69 + 12 * Math.log2(f / 440));
      const gentle = h > 1 && this.primed.has(partialNote);
      const expected = (f0Peak * 1.2) / h;
      for (let i = lo; i <= hi; i++) {
        this.work[i] = gentle
          ? Math.max(this.work[i] - expected, this.work[i] * 0.05)
          : this.work[i] * 0.08;
      }
    }
  }
}

function now() {
  return performance.now();
}

function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  const buffer = new ArrayBuffer(44 + length * 2);
  const v = new DataView(buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, length * 2, true);
  let o = 44;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      const x = Math.max(-1, Math.min(1, c[i]));
      v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}
function clamp01(x: number) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
