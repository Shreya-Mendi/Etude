import { NoteEmitter, type NoteInput } from "./NoteInput";

/**
 * Computer keyboard as a stand-in piano. Not a product feature — it exists so
 * the lesson loop, scoring and visuals can be developed and demoed without a
 * piano in the room, and so the mic detector has something to be compared to.
 *
 * Layout follows the usual tracker convention: the home row is the white keys
 * from middle C, the row above holds the sharps where they physically fall.
 */
const LAYOUT: Record<string, number> = {
  // white keys, C4..E5
  a: 60, // C4
  s: 62,
  d: 64,
  f: 65,
  g: 67,
  h: 69,
  j: 71,
  k: 72, // C5
  l: 74,
  ";": 76,
  // black keys
  w: 61,
  e: 63,
  t: 66,
  y: 68,
  u: 70,
  o: 73,
  p: 75,
};

export class QwertyInput implements NoteInput {
  readonly name = "Computer keyboard";

  private emitter = new NoteEmitter();
  private held = new Set<string>();
  private active = false;

  async start(): Promise<void> {
    if (this.active) return;
    window.addEventListener("keydown", this.down);
    window.addEventListener("keyup", this.up);
    window.addEventListener("blur", this.releaseAll);
    this.active = true;
  }

  stop(): void {
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up);
    window.removeEventListener("blur", this.releaseAll);
    this.releaseAll();
    this.active = false;
  }

  onNoteOn(cb: Parameters<NoteInput["onNoteOn"]>[0]) {
    this.emitter.onNoteOn(cb);
  }
  onNoteOff(cb: Parameters<NoteInput["onNoteOff"]>[0]) {
    this.emitter.onNoteOff(cb);
  }
  setExpectation(): void {}

  private down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const midi = LAYOUT[key];
    if (midi === undefined || this.held.has(key)) return;
    e.preventDefault();
    this.held.add(key);
    this.emitter.emitOn({ midi, velocity: 0.7, time: performance.now() });
  };

  private up = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const midi = LAYOUT[key];
    if (midi === undefined || !this.held.has(key)) return;
    this.held.delete(key);
    this.emitter.emitOff({ midi, velocity: 0, time: performance.now() });
  };

  private releaseAll = () => {
    for (const key of this.held) {
      this.emitter.emitOff({
        midi: LAYOUT[key],
        velocity: 0,
        time: performance.now(),
      });
    }
    this.held.clear();
  };
}
