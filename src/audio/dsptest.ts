import { MicInput } from "./MicInput";
import { fullNoteName, midiToHz } from "../music/notes";

/**
 * Drive the microphone detector with synthesised tones, where the right answer
 * is known, and report what it actually heard.
 *
 * The microphone path is the least verifiable part of this project — you can't
 * unit-test a room. This substitutes an oscillator for the room: sawtooth
 * waves have a full harmonic series, so they exercise the same harmonic-sum
 * and octave-peeling logic a real piano note does.
 *
 * From the browser console:
 *
 *     import('/src/audio/dsptest.ts').then(m => m.runDspTest())
 */

export interface TestCase {
  label: string;
  midi: number[];
  /** Notes that must be reported. Defaults to `midi`. */
  expect?: number[];
  /** Prime the detector, as a lesson would. */
  prime?: boolean;
  /**
   * Relative partial amplitudes, fundamental first. Defaults to a sawtooth
   * (1/h). Bass piano strings often have a 2nd partial louder than the 1st.
   */
  partials?: number[];
}

const CASES: TestCase[] = [
  { label: "single note, primed", midi: [60], prime: true },
  { label: "single note, cold", midi: [60] },
  { label: "low register", midi: [41] }, // F2
  { label: "high register", midi: [88] }, // E6
  { label: "octave pair (peeling)", midi: [48, 60] },
  { label: "major triad", midi: [60, 64, 67] },
  { label: "semitone cluster", midi: [60, 61] },
  { label: "bass, weak fundamental", midi: [41], partials: [0.4, 1, 0.8, 0.5, 0.3, 0.2] },
  { label: "quiet note", midi: [67], partials: [0.05, 0.03, 0.02, 0.01] },
  { label: "wide chord, both hands", midi: [43, 50, 64, 67, 72] },
];

export async function runDspTest(): Promise<void> {
  const results: Array<Record<string, unknown>> = [];

  for (const testCase of CASES) {
    results.push(await runCase(testCase));
  }

  // eslint-disable-next-line no-console
  console.table(results);
}

export async function runCase(testCase: TestCase): Promise<Record<string, unknown>> {
  // A live AudioContext, not an OfflineAudioContext: the detector reads its
  // analyser from requestAnimationFrame, which offline rendering never drives.
  const ctx = new AudioContext();
  const heard = new Set<number>();

  const mic = new MicInput();
  mic.onNoteOn((e) => heard.add(e.midi));

  const merger = ctx.createGain();
  merger.gain.value = 0.3 / testCase.midi.length;

  testCase.midi.forEach((midi, i) => {
    const osc = ctx.createOscillator();
    if (testCase.partials) {
      const n = testCase.partials.length + 1;
      const real = new Float32Array(n);
      const imag = new Float32Array(n);
      testCase.partials.forEach((a, i) => (imag[i + 1] = a));
      osc.setPeriodicWave(ctx.createPeriodicWave(real, imag, { disableNormalization: true }));
    } else {
      // Sawtooth gives every harmonic, like a struck string, so the harmonic
      // sum and the subtraction step both get exercised.
      osc.type = "sawtooth";
    }
    osc.frequency.value = midiToHz(midi);
    osc.connect(merger);
    // Stagger the starts. Oscillators begun on the same sample are phase
    // locked, and a sawtooth's even partials are inverted, so C3's second
    // harmonic cancels C4's fundamental outright. Real strings never do that.
    osc.start(ctx.currentTime + i * 0.0137);
  });

  await mic.start(merger);
  mic.setExpectation(testCase.prime ? testCase.midi : []);

  // Let several analysis frames run — detection needs the smoothing and
  // minimum-duration gates to settle.
  await new Promise((r) => setTimeout(r, 600));
  mic.stop();
  await ctx.close();

  const want = (testCase.expect ?? testCase.midi).slice().sort((a, b) => a - b);
  const got = [...heard].sort((a, b) => a - b);
  const missing = want.filter((m) => !heard.has(m));
  const extra = got.filter((m) => !want.includes(m));

  return {
    case: testCase.label,
    wanted: want.map((m) => fullNoteName(m)).join(" "),
    heard: got.map((m) => fullNoteName(m)).join(" ") || "—",
    missing: missing.map((m) => fullNoteName(m)).join(" ") || "none",
    extra: extra.map((m) => fullNoteName(m)).join(" ") || "none",
    pass: missing.length === 0 && extra.length === 0 ? "yes" : "no",
  };
}
