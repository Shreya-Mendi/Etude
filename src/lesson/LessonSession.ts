import type { Lesson, Step } from "../music/lessons";
import type { NoteEvent, NoteInput } from "../audio/NoteInput";

/**
 * Drives one pass through a lesson.
 *
 * Deliberately untimed: the session waits at each step until the learner plays
 * it. Beginners abandon rhythm-locked practice quickly — being dropped for
 * hesitating is the single most common reason people stop. Tempo becomes a
 * goal you opt into once the notes are under the fingers, not a gate on
 * getting through the first bar.
 */

export interface SessionEvents {
  onStep?: (step: Step, index: number, total: number) => void;
  onCorrect?: (step: Step, index: number) => void;
  onWrong?: (played: number, expected: number[]) => void;
  onFinish?: (report: SessionReport) => void;
  onPressedChange?: (pressed: Set<number>) => void;
}

export interface SessionReport {
  lessonId: string;
  durationMs: number;
  totalSteps: number;
  cleanSteps: number; // steps hit with no wrong note first
  wrongNotes: number;
  longestStreak: number;
  accuracy: number; // 0..1
}

/**
 * A chord counts when every note has been heard within this window. A
 * microphone's detections flicker, so "all down at the same instant" would
 * make a five-note chord nearly impossible; "all heard within a beat or so"
 * is how a teacher hears it too.
 */
const CHORD_WINDOW_MS = 1200;

/** A note this far from anything expected is the room, not the learner. */
const FAR_SEMITONES = 24;

export class LessonSession {
  private index = 0;
  private pressed = new Set<number>();
  private heardAt = new Map<number, number>();
  /** Pending "good enough" completion, waiting for stragglers. */
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private startedAt = 0;
  private wrongNotes = 0;
  private cleanSteps = 0;
  private streak = 0;
  private longestStreak = 0;
  private stepWasClean = true;
  private finished = false;

  constructor(
    private lesson: Lesson,
    private input: NoteInput,
    private events: SessionEvents = {},
  ) {}

  /**
   * Note events are pushed in by the caller rather than subscribed to here,
   * so that swapping lessons or input backends can't leave a dead session
   * still listening on the emitter.
   */
  start(): void {
    this.startedAt = performance.now();
    this.enterStep(0);
  }

  get currentStep(): Step | undefined {
    return this.lesson.steps[this.index];
  }

  get progress(): number {
    return this.index / this.lesson.steps.length;
  }

  /** Skip the current step without credit — for when someone is stuck. */
  skip(): void {
    if (this.finished) return;
    this.stepWasClean = false;
    this.streak = 0;
    this.advance();
  }

  private enterStep(i: number): void {
    this.index = i;
    this.stepWasClean = true;
    this.heardAt.clear();
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    const step = this.lesson.steps[i];
    if (!step) return;

    // Hand the detector its hypothesis set. This is what makes mic input
    // tractable — see MicInput for why.
    this.input.setExpectation(step.midi);
    this.events.onStep?.(step, i, this.lesson.steps.length);
  }

  noteOn = (e: NoteEvent) => {
    if (this.finished) return;
    const step = this.currentStep;
    if (!step) return;

    this.pressed.add(e.midi);
    this.events.onPressedChange?.(new Set(this.pressed));

    if (!step.midi.includes(e.midi)) {
      // Far from everything expected: a phantom from the room, not a slip.
      // Shown on the keys, not scored, not scolded.
      const near = step.midi.some((m) => Math.abs(m - e.midi) <= FAR_SEMITONES);
      if (!near) return;
      this.wrongNotes++;
      this.stepWasClean = false;
      this.streak = 0;
      this.events.onWrong?.(e.midi, step.midi);
      return;
    }

    // A chord completes when every note has been heard recently, whether or
    // not the detector still has all of them on at this instant. A note that
    // doubles a heard note at the octave is forgiven, because that is exactly
    // the note a microphone folds into its neighbour; and a chord of four or
    // more may be short one note, which is how a teacher hears a big chord.
    const now = e.time || performance.now();
    this.heardAt.set(e.midi, now);
    const window = step.midi.length > 1 ? CHORD_WINDOW_MS : 0;
    const heard = (m: number) => {
      const t = this.heardAt.get(m);
      return t !== undefined && now - t <= window;
    };
    const missing = step.midi.filter((m) => !heard(m));
    const forgivable = missing.filter((m) =>
      step.midi.some((h) => h !== m && heard(h) && Math.abs(h - m) % 12 === 0),
    );
    const unforgiven = missing.length - forgivable.length;
    const allowance = step.midi.length >= 4 ? 1 : 0;
    if (unforgiven > allowance) return;
    if (missing.length > 0) {
      // Good enough, but give the last note a moment to arrive before
      // settling for it; a chord's notes rarely land in the same frame.
      if (!this.settleTimer) {
        this.settleTimer = setTimeout(() => {
          this.settleTimer = null;
          if (this.currentStep === step && !this.finished) this.complete(step);
        }, 350);
      }
      return;
    }
    this.complete(step);
  };

  private complete(step: Step): void {
    if (this.settleTimer) clearTimeout(this.settleTimer);
    this.settleTimer = null;
    if (this.stepWasClean) {
      this.cleanSteps++;
      this.streak++;
      this.longestStreak = Math.max(this.longestStreak, this.streak);
    }
    this.events.onCorrect?.(step, this.index);
    this.advance();
  };

  noteOff = (e: NoteEvent) => {
    this.pressed.delete(e.midi);
    this.events.onPressedChange?.(new Set(this.pressed));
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
    const total = this.lesson.steps.length;
    this.events.onFinish?.({
      lessonId: this.lesson.id,
      durationMs: performance.now() - this.startedAt,
      totalSteps: total,
      cleanSteps: this.cleanSteps,
      wrongNotes: this.wrongNotes,
      longestStreak: this.longestStreak,
      accuracy: total === 0 ? 0 : this.cleanSteps / total,
    });
  }
}
