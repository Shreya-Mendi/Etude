/**
 * The seam.
 *
 * Everything upstream of this interface (mic FFT, MIDI, a future ONNX model,
 * a camera) is swappable; everything downstream (the keyboard, the score, the
 * scoring loop) only ever sees note-on and note-off events. Adding Onsets &
 * Velocities or Basic Pitch later means writing one more class here and
 * changing one line in main.ts.
 */

export interface NoteEvent {
  /** MIDI note number. 60 = middle C. */
  midi: number;
  /** 0..1. Mic backends estimate this from onset energy; MIDI reports it. */
  velocity: number;
  /** performance.now() at detection, in ms. */
  time: number;
}

export type NoteHandler = (e: NoteEvent) => void;

export interface NoteInput {
  readonly name: string;

  /** Prompt for permission / open the device. Rejects if unavailable. */
  start(): Promise<void>;
  stop(): void;

  onNoteOn(cb: NoteHandler): void;
  onNoteOff(cb: NoteHandler): void;

  /**
   * Tell the backend which notes are plausible right now.
   *
   * This is the whole trick. Blind 88-key polyphonic transcription is a hard
   * research problem; deciding whether a *specific* expected note is sounding
   * is nearly trivial. A learning app always knows what it asked for, so we
   * hand that context down to the detector instead of throwing it away.
   *
   * Backends that don't need the hint (MIDI) ignore it.
   */
  setExpectation(midiNotes: number[]): void;
}

/** Small helper so backends don't each reimplement listener bookkeeping. */
export class NoteEmitter {
  private onHandlers: NoteHandler[] = [];
  private offHandlers: NoteHandler[] = [];

  onNoteOn(cb: NoteHandler) {
    this.onHandlers.push(cb);
  }
  onNoteOff(cb: NoteHandler) {
    this.offHandlers.push(cb);
  }
  emitOn(e: NoteEvent) {
    for (const h of this.onHandlers) h(e);
  }
  emitOff(e: NoteEvent) {
    for (const h of this.offHandlers) h(e);
  }
  clear() {
    this.onHandlers = [];
    this.offHandlers = [];
  }
}
