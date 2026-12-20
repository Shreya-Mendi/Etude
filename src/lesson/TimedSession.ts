import type { Lesson, Step } from "../music/lessons";
import type { NoteEvent, NoteInput } from "../audio/NoteInput";

/**
 * A pass through a phrase on the clock.
 *
 * The untimed session waits for the learner at every note. This one does not:
 * the river flows at the given tempo and each note has a window around its
 * beat. Played inside the window, it is a hit; the window closes without it,
 * it is a miss and the music moves on. Wrong notes count separately. It is
 * the last stage of a phrase, only reached once the notes are under the
 * fingers, and it starts with a count-in so nobody is ambushed by bar one.
 */

export interface TimedEvents {
  onStep?: (step: Step, index: number, total: number) => void;
  onHit?: (step: Step, index: number) => void;
  onMiss?: (step: Step, index: number) => void;
  onWrong?: (played: number, expected: number[]) => void;
  onBeat?: (beat: number) => void;
  onCountIn?: (beatsLeft: number) => void;
  onFinish?: (report: TimedReport) => void;
}

export interface TimedReport {
  lessonId: string;
  durationMs: number;
  totalSteps: number;
  hits: number;
  misses: number;
  wrongNotes: number;
  accuracy: number; // hits / total
  tempo: number;
}

/** Beats before a note's time in which it counts, and after. */
const EARLY = 0.4;
const LATE = 0.6;
const COUNT_IN = 3;

export class TimedSession {
  private index = 0;
  private pressed = new Set<number>();
  private hitThisStep = new Set<number>();
  private startedAt = 0;
  private hits = 0;
  private misses = 0;
  private wrongNotes = 0;
  private finished = false;
  private raf = 0;
  private lastCountIn = COUNT_IN + 1;
  private firstAt: number;

  constructor(
    private lesson: Lesson,
    private input: NoteInput,
    private tempo: number,
    private events: TimedEvents = {},
  ) {
    this.firstAt = lesson.steps[0]?.at ?? 0;
  }

  get currentStep(): Step | undefined {
    return this.lesson.steps[this.index];
  }

  /** Beats elapsed since the first note's time; negative during the count-in. */
  get beat(): number {
    return ((performance.now() - this.startedAt) / 60000) * this.tempo - COUNT_IN + this.firstAt;
  }

  start(): void {
    this.startedAt = performance.now();
    this.enterStep(0);
    this.tick();
  }

  stop(): void {
    this.finished = true;
    cancelAnimationFrame(this.raf);
  }

  skip(): void {
    const step = this.currentStep;
    if (!step || this.finished) return;
    this.misses++;
    this.events.onMiss?.(step, this.index);
    this.advance();
  }

  private enterStep(i: number): void {
    this.index = i;
    this.hitThisStep.clear();
    const step = this.lesson.steps[i];
    if (!step) return;
    // Prime this step and the next so an early note still reads as itself.
    const next = this.lesson.steps[i + 1];
    this.input.setExpectation([...step.midi, ...(next?.midi ?? [])]);
    this.events.onStep?.(step, i, this.lesson.steps.length);
  }

  private tick = () => {
    if (this.finished) return;
    this.raf = requestAnimationFrame(this.tick);
    const beat = this.beat;
    this.events.onBeat?.(beat);

    const toFirst = this.firstAt - beat;
    if (toFirst > 0) {
      const left = Math.ceil(toFirst);
      if (left !== this.lastCountIn && left <= COUNT_IN) {
        this.lastCountIn = left;
        this.events.onCountIn?.(left);
      }
    }

    const step = this.currentStep;
    if (!step) return;
    if (beat > (step.at ?? 0) + LATE) {
      // The window closed. Whatever was hit stays hit; the rest is a miss.
      this.misses++;
      this.events.onMiss?.(step, this.index);
      this.advance();
    }
  };

  noteOn = (e: NoteEvent) => {
    if (this.finished) return;
    const step = this.currentStep;
    if (!step) return;
    this.pressed.add(e.midi);

    const beat = this.beat;
    const inWindow = beat >= (step.at ?? 0) - EARLY;
    if (step.midi.includes(e.midi) && inWindow) {
      this.hitThisStep.add(e.midi);
      if (step.midi.every((m) => this.hitThisStep.has(m))) {
        this.hits++;
        this.events.onHit?.(step, this.index);
        this.advance();
      }
      return;
    }
    // Early for the next step is not wrong, just early; anything else is.
    const next = this.lesson.steps[this.index + 1];
    if (next?.midi.includes(e.midi)) return;
    this.wrongNotes++;
    this.events.onWrong?.(e.midi, step.midi);
  };

  noteOff = (e: NoteEvent) => {
    this.pressed.delete(e.midi);
  };

  private advance(): void {
    const next = this.index + 1;
    if (next >= this.lesson.steps.length) {
      this.finish();
      return;
    }
    this.enterStep(next);
  }

  private finish(): void {
    this.finished = true;
    cancelAnimationFrame(this.raf);
    const total = this.lesson.steps.length;
    this.events.onFinish?.({
      lessonId: this.lesson.id,
      durationMs: performance.now() - this.startedAt,
      totalSteps: total,
      hits: this.hits,
      misses: this.misses,
      wrongNotes: this.wrongNotes,
      accuracy: total === 0 ? 0 : this.hits / total,
      tempo: this.tempo,
    });
  }
}
