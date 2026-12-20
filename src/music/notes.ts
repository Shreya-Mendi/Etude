/**
 * Note maths. MIDI numbers are the single source of truth everywhere in the
 * app — 60 is middle C. Names and frequencies are derived, never stored.
 */

export const A4_MIDI = 69;
export const A4_HZ = 440;

const SHARP_NAMES = [
  "C",
  "C♯",
  "D",
  "D♯",
  "E",
  "F",
  "F♯",
  "G",
  "G♯",
  "A",
  "A♯",
  "B",
] as const;

const FLAT_NAMES = [
  "C",
  "D♭",
  "D",
  "E♭",
  "E",
  "F",
  "G♭",
  "G",
  "A♭",
  "A",
  "B♭",
  "B",
] as const;

/** Semitone offsets within an octave that are white keys. */
const WHITE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];

export function midiToHz(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - A4_MIDI) / 12);
}

export function hzToMidi(hz: number): number {
  return A4_MIDI + 12 * Math.log2(hz / A4_HZ);
}

export function isBlackKey(midi: number): boolean {
  return !WHITE_OFFSETS.includes(((midi % 12) + 12) % 12);
}

export function octaveOf(midi: number): number {
  return Math.floor(midi / 12) - 1;
}

export function noteName(midi: number, prefer: "sharp" | "flat" = "sharp") {
  const names = prefer === "flat" ? FLAT_NAMES : SHARP_NAMES;
  return names[((midi % 12) + 12) % 12];
}

/** e.g. 60 -> "C4" */
export function fullNoteName(midi: number, prefer: "sharp" | "flat" = "sharp") {
  return `${noteName(midi, prefer)}${octaveOf(midi)}`;
}

/**
 * Position on a treble/bass staff, measured in diatonic steps from middle C.
 * Middle C is 0, D4 is 1, B3 is -1. Accidentals do not move a note.
 */
export function diatonicStep(midi: number): number {
  const pc = ((midi % 12) + 12) % 12;
  const oct = octaveOf(midi);
  // Round a black key down to the white key it is spelled above.
  const idx = WHITE_OFFSETS.findIndex((w) => w >= pc);
  const degree = idx === -1 ? 6 : idx;
  return (oct - 4) * 7 + degree;
}
