/**
 * Lesson data.
 *
 * Everything shipped in the repo is public domain — Beethoven, trad. English,
 * Satie. That is a deliberate constraint, not a placeholder: distributing
 * transcriptions of in-copyright songs needs per-song print/arrangement
 * licences, which is exactly why every commercial competitor's catalogue is
 * small. User-supplied scores go through the import path instead, where the
 * user already holds the copy.
 */

export type Hand = "left" | "right";

export interface Step {
  /** Notes struck together. One entry = a single note; more = a chord. */
  midi: number[];
  /** Duration in beats. */
  beats: number;
  /** Fingering, parallel to `midi`. 1 = thumb … 5 = little finger. */
  fingers?: number[];
  /** The hand of the step as a whole; the first note's hand when mixed. */
  hand?: Hand;
  /** Hand per note, parallel to `midi`, when a step uses both hands. */
  hands?: Hand[];
  /** Shown in the coach strip when this step becomes active. */
  hint?: string;
  /** Onset in beats from the start of the piece. Filled by `withTiming`. */
  at?: number;
  /** Zero-based bar this step begins in. Filled by `withTiming`. */
  bar?: number;
}

export interface Lesson {
  id: string;
  title: string;
  composer: string;
  year: string;
  keySignature: string;
  /** Beats per minute at full speed. Practice starts slower. */
  tempo: number;
  /** Top number of the time signature. Defaults to 4. */
  beatsPerBar?: number;
  /** One-line framing shown under the title. */
  blurb: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  steps: Step[];
}

/**
 * Authoring helper: two hands written as separate lines of [note(s), beats],
 * merged by onset into steps. A note of 0 is a rest. Beats are whatever
 * unit the piece counts in; Für Elise counts eighths.
 */
type Line = Array<[number | number[], number, number?] | [number | number[], number, number[]]>;

function twoHands(
  right: Line,
  left: Line,
  beatsPerBar: number,
  hints: Record<number, string> = {},
): Step[] {
  type Ev = { at: number; midi: number[]; beats: number; hand: Hand; fingers?: number[] };
  const events: Ev[] = [];
  const walk = (line: Line, hand: Hand) => {
    let at = 0;
    for (const [note, beats, fingers] of line) {
      const midi = (Array.isArray(note) ? note : [note]).filter((m) => m > 0);
      if (midi.length) {
        const f = fingers === undefined ? undefined : Array.isArray(fingers) ? fingers : [fingers];
        events.push({ at, midi, beats, hand, fingers: f });
      }
      at += beats;
    }
  };
  walk(right, "right");
  walk(left, "left");
  events.sort((a, b) => a.at - b.at || (a.hand === "right" ? -1 : 1));

  const steps: Step[] = [];
  let i = 0;
  while (i < events.length) {
    const at = events[i].at;
    const group: Ev[] = [];
    while (i < events.length && Math.abs(events[i].at - at) < 1e-6) group.push(events[i++]);
    const midi = group.flatMap((g) => g.midi);
    const hands = group.flatMap((g) => g.midi.map(() => g.hand));
    const fingers = group.flatMap((g) => g.midi.map((_, k) => g.fingers?.[k] ?? 0));
    const next = events[i]?.at;
    const step: Step = {
      midi,
      beats: next === undefined ? Math.max(...group.map((g) => g.beats)) : next - at,
      hand: hands[0],
      hands: hands.some((h) => h !== hands[0]) ? hands : undefined,
      fingers: fingers.some((f) => f > 0) ? fingers : undefined,
      at,
      bar: Math.floor(at / beatsPerBar + 1e-6),
    };
    const hint = hints[steps.length];
    if (hint) step.hint = hint;
    steps.push(step);
  }
  return steps;
}

// Note numbers, so the lines below read as music rather than as integers.
const C3 = 48, D3 = 50, E3 = 52, F3 = 53, G3 = 55, A3 = 57;
const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69, B4 = 71;
const C5 = 72, D5 = 74, E5 = 76, F5 = 77, G5 = 79;
const Gs4 = 68, Ds5 = 75, Fs4 = 66, Fs5 = 78, Gs3 = 56;
const A2 = 45, E2 = 40, G2 = 43, F2 = 41;

export const LESSONS: Lesson[] = [
  {
    id: "twinkle",
    title: "Twinkle, Twinkle",
    composer: "Traditional",
    year: "18th c.",
    keySignature: "C major",
    tempo: 92,
    beatsPerBar: 4,
    difficulty: 1,
    blurb:
      "Six notes in the right hand, four in the left. The whole of the first week of piano is in here: a still hand, one finger per key, and a bass note that changes when the harmony does.",
    steps: twoHands(
      [
        [C4, 1, 1], [C4, 1, 1], [G4, 1, 5], [G4, 1, 5], [A4, 1, 5], [A4, 1, 5], [G4, 2, 5],
        [F4, 1, 4], [F4, 1, 4], [E4, 1, 3], [E4, 1, 3], [D4, 1, 2], [D4, 1, 2], [C4, 2, 1],
        [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [F4, 1, 4], [E4, 1, 3], [E4, 1, 3], [D4, 2, 2],
        [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [F4, 1, 4], [E4, 1, 3], [E4, 1, 3], [D4, 2, 2],
        [C4, 1, 1], [C4, 1, 1], [G4, 1, 5], [G4, 1, 5], [A4, 1, 5], [A4, 1, 5], [G4, 2, 5],
        [F4, 1, 4], [F4, 1, 4], [E4, 1, 3], [E4, 1, 3], [D4, 1, 2], [D4, 1, 2], [C4, 2, 1],
      ],
      [
        [C3, 2, 5], [E3, 2, 3], [F3, 2, 2], [C3, 2, 5],
        [F3, 2, 2], [C3, 2, 5], [G3, 2, 1], [C3, 2, 5],
        [C3, 2, 5], [G3, 2, 1], [C3, 2, 5], [G3, 2, 1],
        [C3, 2, 5], [G3, 2, 1], [C3, 2, 5], [G3, 2, 1],
        [C3, 2, 5], [E3, 2, 3], [F3, 2, 2], [C3, 2, 5],
        [F3, 2, 2], [C3, 2, 5], [G3, 2, 1], [C3, 2, 5],
      ],
      4,
      { 0: "Thumb on middle C, little finger on G. The right hand does not move all piece." },
    ),
  },

  {
    id: "ode-to-joy",
    title: "Ode to Joy",
    composer: "Ludwig van Beethoven",
    year: "1824",
    keySignature: "C major",
    tempo: 100,
    beatsPerBar: 4,
    difficulty: 2,
    blurb:
      "The whole melody sits under one still right hand, thumb on middle C. The left hand holds a bass note per bar, which is where the harmony lives.",
    steps: twoHands(
      [
        [E4, 1, 3], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
        [C4, 1, 1], [C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [E4, 1.5, 3], [D4, 0.5, 2], [D4, 2, 2],
        [E4, 1, 3], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
        [C4, 1, 1], [C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [D4, 1.5, 2], [C4, 0.5, 1], [C4, 2, 1],
        [D4, 1, 2], [D4, 1, 2], [E4, 1, 3], [C4, 1, 1], [D4, 1, 2], [E4, 0.5, 3], [F4, 0.5, 4], [E4, 1, 3], [C4, 1, 1],
        [D4, 1, 2], [E4, 0.5, 3], [F4, 0.5, 4], [E4, 1, 3], [D4, 1, 2], [C4, 1, 1], [D4, 1, 2], [G3, 2, 1],
        [E4, 1, 3], [E4, 1, 3], [F4, 1, 4], [G4, 1, 5], [G4, 1, 5], [F4, 1, 4], [E4, 1, 3], [D4, 1, 2],
        [C4, 1, 1], [C4, 1, 1], [D4, 1, 2], [E4, 1, 3], [D4, 1.5, 2], [C4, 0.5, 1], [C4, 2, 1],
      ],
      [
        [C3, 4, 5], [G3, 4, 1], [C3, 4, 5], [G3, 2, 1], [C3, 2, 5],
        [C3, 4, 5], [G3, 4, 1], [C3, 4, 5], [G3, 2, 1], [C3, 2, 5],
        [G3, 4, 1], [C3, 4, 5], [G3, 4, 1], [G3, 4, 1],
        [C3, 4, 5], [G3, 4, 1], [C3, 4, 5], [G3, 2, 1], [C3, 2, 5],
      ],
      4,
      { 0: "Right hand: thumb on middle C, third finger on E. Left hand: little finger on the C below." },
    ),
  },

  {
    id: "fur-elise",
    title: "Für Elise",
    composer: "Ludwig van Beethoven",
    year: "1810",
    keySignature: "A minor",
    tempo: 132,
    beatsPerBar: 3,
    difficulty: 3,
    blurb:
      "The opening section, counted in eighths. The right hand trills between E and D♯; the left hand answers with the arpeggios everyone knows. Fingering is marked.",
    steps: twoHands(
      [
        [E5, 1, 4], [Ds5, 1, 3],
        [E5, 1, 4], [Ds5, 1, 3], [E5, 1, 4], [B4, 1, 1], [D5, 1, 3], [C5, 1, 2],
        [A4, 2, 1], [0, 1], [C4, 1, 1], [E4, 1, 2], [A4, 1, 3],
        [B4, 2, 4], [0, 1], [E4, 1, 1], [Gs4, 1, 2], [B4, 1, 3],
        [C5, 2, 4], [0, 1], [E4, 1, 1], [E5, 1, 4], [Ds5, 1, 3],
        [E5, 1, 4], [Ds5, 1, 3], [E5, 1, 4], [B4, 1, 1], [D5, 1, 3], [C5, 1, 2],
        [A4, 2, 1], [0, 1], [C4, 1, 1], [E4, 1, 2], [A4, 1, 3],
        [B4, 2, 4], [0, 1], [E4, 1, 1], [C5, 1, 4], [B4, 1, 3],
        [A4, 3, 1],
      ],
      [
        [0, 2],
        [0, 6],
        [A2, 1, 5], [E3, 1, 2], [A3, 1, 1], [0, 3],
        [E2, 1, 5], [E3, 1, 2], [Gs3, 1, 1], [0, 3],
        [A2, 1, 5], [E3, 1, 2], [A3, 1, 1], [0, 3],
        [0, 6],
        [A2, 1, 5], [E3, 1, 2], [A3, 1, 1], [0, 3],
        [E2, 1, 5], [E3, 1, 2], [Gs3, 1, 1], [0, 3],
        [A2, 1, 5], [E3, 1, 2], [A3, 1, 1],
      ],
      3,
      {
        0: "Fourth finger on E, third on D♯. Keep the wrist loose; this is a rocking motion, not two separate hits.",
      },
    ),
  },

  {
    id: "minuet-in-g",
    title: "Minuet in G",
    composer: "Christian Petzold",
    year: "c. 1725",
    keySignature: "G major",
    tempo: 112,
    beatsPerBar: 3,
    difficulty: 3,
    blurb:
      "The first eight bars of the minuet from Anna Magdalena Bach's notebook. The right hand moves; the left holds a note per bar. One sharp: every F is F♯.",
    steps: twoHands(
      [
        [D5, 1, 5], [G4, 0.5, 1], [A4, 0.5, 2], [B4, 0.5, 3], [C5, 0.5, 4],
        [D5, 1, 5], [G4, 1, 1], [G4, 1, 1],
        [E5, 1, 5], [C5, 0.5, 3], [D5, 0.5, 4], [E5, 0.5, 5], [Fs5, 0.5, 5],
        [G5, 1, 5], [G4, 1, 1], [G4, 1, 1],
        [C5, 1, 4], [D5, 0.5, 5], [C5, 0.5, 4], [B4, 0.5, 3], [A4, 0.5, 2],
        [B4, 1, 3], [C5, 0.5, 4], [B4, 0.5, 3], [A4, 0.5, 2], [G4, 0.5, 1],
        [Fs4, 1, 2], [G4, 0.5, 3], [A4, 0.5, 4], [B4, 0.5, 5], [G4, 0.5, 3],
        [A4, 2, 4], [0, 1],
      ],
      [
        [G3, 3, 1],
        [G3, 3, 1],
        [C3, 3, 5],
        [G3, 3, 1],
        [C3, 3, 5],
        [G3, 3, 1],
        [D3, 3, 4],
        [G3, 3, 1],
      ],
      3,
      { 0: "Little finger on the high D, then the hand walks down. Left hand: thumb on G, and it stays there for the first two bars." },
    ),
  },

  {
    id: "greensleeves",
    title: "Greensleeves",
    composer: "Traditional English",
    year: "c. 1580",
    keySignature: "A minor",
    tempo: 84,
    beatsPerBar: 3,
    difficulty: 3,
    blurb:
      "Four centuries old and still the best lesson in shaping a long line. The left hand holds one note per bar under a melody that has to travel.",
    steps: twoHands(
      [
        [A4, 1, 1],
        [C5, 2, 3], [D5, 1, 4],
        [E5, 1.5, 5], [F5, 0.5, 5], [E5, 1, 4],
        [D5, 2, 3], [B4, 1, 1],
        [G4, 1.5, 1], [A4, 0.5, 2], [B4, 1, 3],
        [C5, 2, 4], [A4, 1, 2],
        [A4, 1.5, 2], [Gs4, 0.5, 1], [A4, 1, 2],
        [B4, 2, 3], [Gs4, 1, 1],
        [E4, 3, 1],
      ],
      [
        [0, 1],
        [A2, 3, 5],
        [C3, 3, 3],
        [G2, 3, 5],
        [G2, 3, 5],
        [A2, 3, 5],
        [F2, 3, 5],
        [E2, 3, 5],
        [A2, 3, 5],
      ],
      3,
      { 0: "A pickup note before the first full bar. Count it in: one, two, and." },
    ),
  },
];

/** Hand of note `k` in a step: per-note when known, else the step's hand. */
export function handOfNote(step: Step, k: number): Hand {
  return step.hands?.[k] ?? step.hand ?? "right";
}

/** Notes of a step that belong to one hand, with their indices. */
export function notesOfHand(step: Step, hand: Hand): number[] {
  return step.midi.filter((_, k) => handOfNote(step, k) === hand);
}

export function withTiming(lesson: Lesson): Lesson {
  const bpb = lesson.beatsPerBar ?? 4;
  let at = 0;
  const steps = lesson.steps.map((step) => {
    const here = step.at ?? at;
    const next: Step = {
      ...step,
      at: here,
      bar: step.bar ?? Math.floor(here / bpb + 1e-6),
    };
    at = here + step.beats;
    return next;
  });
  return { ...lesson, beatsPerBar: bpb, steps };
}

export function lessonById(id: string): Lesson | undefined {
  return LESSONS.find((l) => l.id === id);
}

/** Every distinct note a lesson uses — drives the keyboard's visible range. */
export function lessonRange(lesson: Lesson): { lo: number; hi: number } {
  const all = lesson.steps.flatMap((s) => s.midi);
  return { lo: Math.min(...all), hi: Math.max(...all) };
}
