import type { Hand, Lesson, Step } from "../lessons";
import type { ImportOptions } from "./musicxml";

/**
 * Standard MIDI File → Lesson.
 *
 * MIDI is the lossier import — it has no fingering and no notion of which hand
 * plays what — but far more sources produce it, and the pitches are exact.
 * Hands are inferred: separate tracks if the file has them, otherwise a split
 * at middle C.
 */

interface MidiNote {
  onset: number; // in quarter notes
  beats: number;
  midi: number;
  track: number;
}

export function parseMidi(buffer: ArrayBuffer, options: ImportOptions = {}): Lesson {
  const view = new DataView(buffer);

  if (str(view, 0, 4) !== "MThd") throw new Error("That isn't a MIDI file.");
  const division = view.getUint16(12, false);
  if (division & 0x8000) {
    throw new Error("SMPTE-timed MIDI files aren't supported.");
  }
  const ticksPerQuarter = division || 480;
  const trackCount = view.getUint16(10, false);

  const notes: MidiNote[] = [];
  let microsPerQuarter = 500000; // 120bpm default
  let name: string | undefined;
  let beatsPerBar = 0;

  let p = 14;
  for (let t = 0; t < trackCount && p < view.byteLength; t++) {
    if (str(view, p, 4) !== "MTrk") break;
    const length = view.getUint32(p + 4, false);
    const end = p + 8 + length;
    p += 8;

    let tick = 0;
    let status = 0;
    const sounding = new Map<number, number>(); // midi -> onset tick

    while (p < end) {
      const [delta, after] = readVarInt(view, p);
      p = after;
      tick += delta;

      let byte = view.getUint8(p);
      if (byte & 0x80) {
        status = byte;
        p++;
      } // else running status: reuse the previous status byte

      const command = status & 0xf0;

      if (status === 0xff) {
        const type = view.getUint8(p++);
        const [len, afterLen] = readVarInt(view, p);
        p = afterLen;
        if (type === 0x51 && len === 3) {
          microsPerQuarter =
            (view.getUint8(p) << 16) | (view.getUint8(p + 1) << 8) | view.getUint8(p + 2);
        } else if ((type === 0x03 || type === 0x01) && !name && len > 0) {
          // Some exporters pad names with NULs, which defeats any later match.
          name = str(view, p, len).replace(/\0/g, "").trim() || undefined;
        } else if (type === 0x58 && len >= 2 && !beatsPerBar) {
          // Time signature: numerator, then denominator as a power of two.
          const nn = view.getUint8(p);
          const dd = Math.pow(2, view.getUint8(p + 1));
          beatsPerBar = (nn * 4) / dd;
        }
        p += len;
        continue;
      }

      if (status === 0xf0 || status === 0xf7) {
        const [len, afterLen] = readVarInt(view, p);
        p = afterLen + len;
        continue;
      }

      if (command === 0x90 || command === 0x80) {
        const midi = view.getUint8(p++);
        const velocity = view.getUint8(p++);
        if (command === 0x90 && velocity > 0) {
          sounding.set(midi, tick);
        } else {
          const start = sounding.get(midi);
          if (start != null) {
            sounding.delete(midi);
            notes.push({
              onset: start / ticksPerQuarter,
              beats: Math.max(0.125, (tick - start) / ticksPerQuarter),
              midi,
              track: t,
            });
          }
        }
      } else if (command === 0xc0 || command === 0xd0) {
        p += 1;
      } else if (command >= 0xa0 && command <= 0xe0) {
        p += 2;
      } else {
        p++; // unknown: skip a byte rather than spin
      }
    }
    p = end;
  }

  if (notes.length === 0) throw new Error("No notes found in that MIDI file.");

  const hands = assignHands(notes);
  const wanted = options.hands ?? "right";
  const kept = notes.filter(
    (_, i) => wanted === "both" || hands[i] === wanted,
  );

  if (kept.length === 0) {
    throw new Error(`No ${wanted}-hand notes found. Try importing both hands.`);
  }

  return {
    id: `import-${Date.now().toString(36)}`,
    // Track names are usually the instrument, not the piece.
    title:
      name && !/^(piano|grand piano|acoustic grand|track ?\d*|untitled|midi)$/i.test(name)
        ? name
        : options.fallbackTitle ?? name ?? "Imported MIDI",
    composer: "",
    year: "",
    keySignature: "",
    tempo: Math.round(60000000 / microsPerQuarter),
    beatsPerBar: beatsPerBar || 4,
    difficulty: 3,
    blurb: "Imported from your own MIDI file. Fingering isn't in MIDI, so there are no finger numbers.",
    steps: groupIntoSteps(kept, hands, notes, options.maxSteps ?? 4000),
  };
}

/**
 * If the file separates hands into tracks, trust that. Otherwise fall back to
 * splitting at middle C, which is right far more often than it is wrong.
 */
function assignHands(notes: MidiNote[]): Hand[] {
  const tracks = new Set(notes.map((n) => n.track));
  if (tracks.size >= 2) {
    const ordered = [...tracks].sort((a, b) => a - b);
    // The track with the higher average pitch is the right hand.
    const meanPitch = new Map<number, number>();
    for (const t of ordered) {
      const inTrack = notes.filter((n) => n.track === t);
      meanPitch.set(t, inTrack.reduce((s, n) => s + n.midi, 0) / inTrack.length);
    }
    const highest = [...meanPitch.entries()].sort((a, b) => b[1] - a[1])[0][0];
    // Trust the track, except where the pitch makes the track implausible:
    // a G2 doubled into the melody track is still played by the left hand.
    return notes.map((n) =>
      n.midi < 53 ? "left" : n.midi > 67 ? "right" : n.track === highest ? "right" : "left",
    );
  }
  return notes.map((n) => (n.midi >= 60 ? "right" : "left"));
}

function groupIntoSteps(
  kept: MidiNote[],
  hands: Hand[],
  all: MidiNote[],
  maxSteps: number,
): Step[] {
  const handOf = new Map(all.map((n, i) => [n, hands[i]] as const));
  const sorted = [...kept].sort((a, b) => a.onset - b.onset || a.midi - b.midi);

  const steps: Step[] = [];
  let i = 0;
  while (i < sorted.length && steps.length < maxSteps) {
    const onset = sorted[i].onset;
    const group: MidiNote[] = [];
    // A 1/64-note window, so near-simultaneous notes from a humanised
    // performance still read as one chord.
    while (i < sorted.length && sorted[i].onset - onset < 0.0625) {
      group.push(sorted[i]);
      i++;
    }
    // Arrangements often double a note across tracks; one key is one key.
    const seen = new Set<number>();
    const unique = group.filter((n) => (seen.has(n.midi) ? false : (seen.add(n.midi), true)));
    const hands = unique.map((n) => handOf.get(n) ?? "right");
    steps.push({
      midi: unique.map((n) => n.midi),
      beats: Math.max(...unique.map((n) => n.beats)),
      hand: hands[0],
      hands: hands.some((h) => h !== hands[0]) ? hands : undefined,
      at: onset,
    });
  }
  return steps;
}

function readVarInt(view: DataView, p: number): [number, number] {
  let value = 0;
  for (let i = 0; i < 4; i++) {
    const byte = view.getUint8(p++);
    value = (value << 7) | (byte & 0x7f);
    if (!(byte & 0x80)) break;
  }
  return [value, p];
}

function str(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}
