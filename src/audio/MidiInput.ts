import { NoteEmitter, type NoteInput } from "./NoteInput";

/**
 * Web MIDI backend. Exact, sub-10ms, and free of every ambiguity the mic
 * detector has to fight. If a digital piano is plugged in, prefer this —
 * it is also the ground truth to test the mic detector against.
 */
export class MidiInput implements NoteInput {
  readonly name = "MIDI";

  private emitter = new NoteEmitter();
  private access: MIDIAccess | null = null;
  private bound: MIDIInput[] = [];

  static isSupported(): boolean {
    return typeof navigator !== "undefined" && "requestMIDIAccess" in navigator;
  }

  async start(): Promise<void> {
    if (!MidiInput.isSupported()) {
      throw new Error("Web MIDI is not available in this browser.");
    }
    this.access = await navigator.requestMIDIAccess({ sysex: false });
    this.bindAll();
    this.access.onstatechange = () => this.bindAll();

    if (this.bound.length === 0) {
      throw new Error("No MIDI devices found. Connect a keyboard and retry.");
    }
  }

  stop(): void {
    for (const input of this.bound) input.onmidimessage = null;
    this.bound = [];
    if (this.access) this.access.onstatechange = null;
    this.access = null;
  }

  onNoteOn(cb: Parameters<NoteInput["onNoteOn"]>[0]) {
    this.emitter.onNoteOn(cb);
  }
  onNoteOff(cb: Parameters<NoteInput["onNoteOff"]>[0]) {
    this.emitter.onNoteOff(cb);
  }

  /** MIDI knows exactly what was pressed; the hint is irrelevant here. */
  setExpectation(): void {}

  /** Names of connected devices, for display. */
  devices(): string[] {
    return this.bound.map((i) => i.name ?? "Unknown device");
  }

  private bindAll() {
    if (!this.access) return;
    this.bound = [];
    this.access.inputs.forEach((input) => {
      input.onmidimessage = this.handle;
      this.bound.push(input);
    });
  }

  private handle = (ev: MIDIMessageEvent) => {
    const data = ev.data;
    if (!data || data.length < 3) return;
    const [status, midi, velocity] = data;
    const command = status & 0xf0;
    const time = performance.now();

    if (command === 0x90 && velocity > 0) {
      this.emitter.emitOn({ midi, velocity: velocity / 127, time });
    } else if (command === 0x80 || (command === 0x90 && velocity === 0)) {
      // Running status: many keyboards send note-on with velocity 0 for off.
      this.emitter.emitOff({ midi, velocity: 0, time });
    }
  };
}
