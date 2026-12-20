import { handOfNote, type Hand, type Lesson, type Step } from "../music/lessons";

/**
 * How a phrase is learned, in order. A phrase that uses both hands is taken
 * one hand at a time, then together, then in time; a one-hand phrase skips
 * straight to notes, then time. Each stage is cleared once; clearing the
 * last one masters the phrase.
 */
export type Stage = "right" | "left" | "both" | "notes" | "time";

export const STAGE_LABEL: Record<Stage, string> = {
  right: "right hand alone",
  left: "left hand alone",
  both: "hands together",
  notes: "the notes",
  time: "in time",
};

export const STAGE_SHORT: Record<Stage, string> = {
  right: "RH",
  left: "LH",
  both: "both",
  notes: "notes",
  time: "time",
};

/**
 * A piece is learned in phrases, never in one go.
 *
 * Koster's point is that fun is the feeling of a pattern being learned, and
 * a pattern has to be short enough to hold in the head. Four bars is the
 * length a beginner can hear as one shape; two bars when the writing is
 * dense. Boundaries sit on bar lines so a phrase ends where the music does.
 */
export interface Phrase {
  index: number;
  /** "Phrase 3" — kept simple so the guide can say it aloud. */
  label: string;
  /** Inclusive step range. */
  from: number;
  to: number;
  /** Inclusive bar range, zero-based. */
  bars: [number, number];
  steps: Step[];
}

/** The most steps a phrase should ask a learner to hold in their head. */
const STEPS_PER_PHRASE = 24;
const BARS_PER_PHRASE = 4;

export function splitIntoPhrases(lesson: Lesson): Phrase[] {
  const steps = lesson.steps;
  if (steps.length === 0) return [];

  const bars = steps.map((s) => s.bar ?? 0);

  // Walk the bars, closing a phrase when the next bar would push it past the
  // step budget, or at four bars. Sparse intros get four bars; a run of
  // sixteenth-note arpeggios gets one bar at a time. Always at least one bar.
  const phrases: Phrase[] = [];
  let from = 0;
  while (from < steps.length) {
    let to = from;
    let startBar = bars[from];
    let lastBarEnd = endOfBar(bars, from);
    to = lastBarEnd;
    while (to + 1 < steps.length) {
      const nextEnd = endOfBar(bars, to + 1);
      const barsSoFar = bars[to] - startBar + 1;
      if (barsSoFar >= BARS_PER_PHRASE) break;
      if (nextEnd - from + 1 > STEPS_PER_PHRASE) break;
      to = nextEnd;
    }
    phrases.push({
      index: phrases.length,
      label: `Phrase ${phrases.length + 1}`,
      from,
      to,
      bars: [startBar, bars[to]],
      steps: steps.slice(from, to + 1),
    });
    from = to + 1;
  }

  // A stub at the end is folded into the last phrase so nobody is asked to
  // "master" three notes.
  if (phrases.length >= 2) {
    const last = phrases[phrases.length - 1];
    if (last.steps.length < 4) {
      const prev = phrases[phrases.length - 2];
      prev.to = last.to;
      prev.bars = [prev.bars[0], last.bars[1]];
      prev.steps = steps.slice(prev.from, prev.to + 1);
      phrases.pop();
    }
  }

  return phrases;
}

/** Index of the last step in the same bar as step `i`. */
function endOfBar(bars: number[], i: number): number {
  let j = i;
  while (j + 1 < bars.length && bars[j + 1] === bars[i]) j++;
  return j;
}

export function handsIn(steps: Step[]): Set<Hand> {
  const hands = new Set<Hand>();
  for (const s of steps) s.midi.forEach((_, k) => hands.add(handOfNote(s, k)));
  return hands;
}

export function stagesFor(phrase: Phrase): Stage[] {
  const hands = handsIn(phrase.steps);
  return hands.size >= 2 ? ["right", "left", "both", "time"] : ["notes", "time"];
}

/**
 * A lesson that is one phrase of another at one stage. Hand stages keep only
 * that hand's notes; steps left with nothing are dropped so the learner is
 * never asked to play a rest.
 */
export function phraseLesson(lesson: Lesson, phrase: Phrase, stage: Stage = "both"): Lesson {
  let steps = phrase.steps;
  if (stage === "right" || stage === "left") {
    steps = phrase.steps
      .map((s) => {
        const keep = s.midi.map((_, k) => handOfNote(s, k) === stage);
        if (!keep.some(Boolean)) return null;
        return {
          ...s,
          midi: s.midi.filter((_, k) => keep[k]),
          fingers: s.fingers?.filter((_, k) => keep[k]),
          hands: undefined,
          hand: stage,
        } as Step;
      })
      .filter((s): s is Step => s !== null);
  }
  return {
    ...lesson,
    id: `${lesson.id}#${phrase.index}`,
    steps,
  };
}
