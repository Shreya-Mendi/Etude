import { noteName } from "./notes";

/**
 * Name a set of notes the way a teacher would say it aloud.
 *
 * One note is a note. Two notes are an interval. Three or more are matched
 * against the chord shapes a beginner meets, with the lowest note preferred
 * as root so inversions still read as the chord they are.
 */

const SHAPES: Array<[string, number[]]> = [
  ["", [0, 4, 7]],
  ["m", [0, 3, 7]],
  ["dim", [0, 3, 6]],
  ["aug", [0, 4, 8]],
  ["sus2", [0, 2, 7]],
  ["sus4", [0, 5, 7]],
  ["7", [0, 4, 7, 10]],
  ["maj7", [0, 4, 7, 11]],
  ["m7", [0, 3, 7, 10]],
  ["dim7", [0, 3, 6, 9]],
  ["m7♭5", [0, 3, 6, 10]],
  ["6", [0, 4, 7, 9]],
  ["m6", [0, 3, 7, 9]],
  ["5", [0, 7]],
];

const INTERVALS = [
  "unison",
  "minor 2nd",
  "major 2nd",
  "minor 3rd",
  "major 3rd",
  "perfect 4th",
  "tritone",
  "perfect 5th",
  "minor 6th",
  "major 6th",
  "minor 7th",
  "major 7th",
  "octave",
];

export function chordName(midi: number[]): string {
  const notes = [...new Set(midi)].sort((a, b) => a - b);
  if (notes.length === 0) return "—";
  if (notes.length === 1) return noteName(notes[0]);

  if (notes.length === 2) {
    const d = notes[1] - notes[0];
    const name = INTERVALS[Math.min(d, 12)] ?? `${d} semitones`;
    return `${noteName(notes[0])}–${noteName(notes[1])} · ${name}`;
  }

  const classes = [...new Set(notes.map((n) => ((n % 12) + 12) % 12))];
  const bass = ((notes[0] % 12) + 12) % 12;

  let best: { root: number; quality: string; size: number; isBass: boolean } | null = null;
  for (const root of classes) {
    const rel = new Set(classes.map((c) => (c - root + 12) % 12));
    for (const [quality, shape] of SHAPES) {
      if (shape.length !== rel.size) continue;
      if (!shape.every((s) => rel.has(s))) continue;
      const candidate = { root, quality, size: shape.length, isBass: root === bass };
      if (!best || (candidate.isBass && !best.isBass)) best = candidate;
    }
  }

  if (best) {
    const inversion = best.isBass ? "" : `/${noteName(notes[0])}`;
    return `${noteName(best.root)}${best.quality}${inversion}`;
  }
  return notes.map((n) => noteName(n)).join(" ");
}
