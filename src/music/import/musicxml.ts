import type { Hand, Lesson, Step } from "../lessons";

/**
 * MusicXML → Lesson.
 *
 * MusicXML is the right import format rather than MIDI because it carries the
 * two things a learner actually needs and MIDI throws away: printed fingering,
 * and which hand plays what (via staff assignment). Nearly every notation
 * program exports it.
 */

export interface ImportOptions {
  /** Which staff to learn. Piano scores put the right hand on staff 1. */
  hands?: "right" | "left" | "both";
  /** Cap the number of steps, so a six-minute piece isn't one huge lesson. */
  maxSteps?: number;
  /** Fallback title if the file carries none. */
  fallbackTitle?: string;
}

const STEP_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

interface RawNote {
  onset: number; // in quarter notes from the start of the piece
  beats: number;
  midi: number;
  finger?: number;
  hand: Hand;
  bar: number; // zero-based measure index
}

export function parseMusicXml(xml: string, options: ImportOptions = {}): Lesson {
  const doc = new DOMParser().parseFromString(xml, "application/xml");

  const parseError = doc.querySelector("parsererror");
  if (parseError) throw new Error("That file isn't valid MusicXML.");

  const root = doc.querySelector("score-partwise");
  if (!root) {
    // score-timewise exists in the spec but essentially nothing emits it.
    throw new Error(
      doc.querySelector("score-timewise")
        ? "This is a timewise MusicXML file, which isn't supported. Re-export as partwise."
        : "No MusicXML score found in that file.",
    );
  }

  const wanted = options.hands ?? "right";
  const notes: RawNote[] = [];
  let tempo = 0;
  let beatsPerBar = 0;

  for (const part of Array.from(root.querySelectorAll(":scope > part"))) {
    let divisions = 1; // ticks per quarter note; can change mid-part
    let cursor = 0; // position in ticks from the start of the part
    let lastOnset = 0;
    let graceOrder = 0;

    const measures = Array.from(part.querySelectorAll(":scope > measure"));
    for (let bar = 0; bar < measures.length; bar++) {
      const measure = measures[bar];
      for (const node of Array.from(measure.children)) {
        switch (node.tagName) {
          case "attributes": {
            const d = num(node.querySelector(":scope > divisions"));
            if (d) divisions = d;
            const beats = num(node.querySelector(":scope > time > beats"));
            const beatType = num(node.querySelector(":scope > time > beat-type"));
            // Express the bar in quarter notes, which is what onsets use.
            if (beats && beatType && !beatsPerBar) beatsPerBar = (beats * 4) / beatType;
            break;
          }

          case "direction": {
            const t = node.querySelector("sound[tempo]")?.getAttribute("tempo");
            if (t && !tempo) tempo = Math.round(parseFloat(t));
            break;
          }

          case "sound": {
            const t = node.getAttribute("tempo");
            if (t && !tempo) tempo = Math.round(parseFloat(t));
            break;
          }

          // backup/forward move the cursor so a second staff can be written
          // after the first within the same measure.
          case "backup":
            cursor -= num(node.querySelector(":scope > duration")) ?? 0;
            break;
          case "forward":
            cursor += num(node.querySelector(":scope > duration")) ?? 0;
            break;

          case "note": {
            const duration = num(node.querySelector(":scope > duration")) ?? 0;
            const isChord = !!node.querySelector(":scope > chord");
            const isGrace = !!node.querySelector(":scope > grace");
            const isRest = !!node.querySelector(":scope > rest");

            if (isRest) {
              if (!isChord) cursor += duration;
              break;
            }

            const pitch = node.querySelector(":scope > pitch");
            if (!pitch) {
              if (!isChord && !isGrace) cursor += duration;
              break;
            }

            // A note that only *ends* a tie is held over from earlier — the
            // learner is already holding the key, so it must not become a
            // step of its own.
            const ties = Array.from(node.querySelectorAll(":scope > tie"));
            const stopsTie = ties.some((t) => t.getAttribute("type") === "stop");
            const startsTie = ties.some((t) => t.getAttribute("type") === "start");
            if (stopsTie && !startsTie) {
              if (!isChord && !isGrace) cursor += duration;
              break;
            }

            const staff = num(node.querySelector(":scope > staff")) ?? 1;
            const hand: Hand = staff >= 2 ? "left" : "right";

            let onset: number;
            if (isGrace) {
              // Grace notes take no time. Nudge them just before the beat so
              // they sort ahead of the note they ornament.
              onset = cursor - 0.001 * ++graceOrder;
            } else if (isChord) {
              onset = lastOnset;
            } else {
              onset = cursor;
              lastOnset = cursor;
              graceOrder = 0;
            }

            if (wanted === "both" || wanted === hand) {
              notes.push({
                onset: onset / divisions,
                beats: isGrace ? 0.25 : duration / divisions,
                midi: toMidi(pitch),
                finger: num(node.querySelector("fingering")) ?? undefined,
                hand,
                bar,
              });
            }

            if (!isChord && !isGrace) cursor += duration;
            break;
          }
        }
      }
    }
  }

  if (notes.length === 0) {
    throw new Error(
      wanted === "both"
        ? "No playable notes found in that score."
        : `No ${wanted}-hand notes found. Try importing both hands.`,
    );
  }

  return {
    id: `import-${Date.now().toString(36)}`,
    title: textOf(root, "work-title") ?? textOf(root, "movement-title") ??
      options.fallbackTitle ?? "Imported score",
    composer: textOf(root, 'creator[type="composer"]') ?? textOf(root, "creator") ?? "",
    year: "",
    keySignature: keyName(root),
    tempo: tempo || 90,
    beatsPerBar: beatsPerBar || 4,
    difficulty: 3,
    blurb: "Imported from your own score.",
    steps: groupIntoSteps(notes, options.maxSteps ?? 4000),
  };
}

/** Notes sharing an onset are struck together, so they become one step. */
function groupIntoSteps(notes: RawNote[], maxSteps: number): Step[] {
  notes.sort((a, b) => a.onset - b.onset || a.midi - b.midi);

  const steps: Step[] = [];
  let i = 0;

  while (i < notes.length && steps.length < maxSteps) {
    const onset = notes[i].onset;
    const group: RawNote[] = [];
    // Quantise lightly: exported onsets can differ in the last decimal place.
    while (i < notes.length && Math.abs(notes[i].onset - onset) < 1e-6) {
      group.push(notes[i]);
      i++;
    }

    steps.push({
      midi: group.map((n) => n.midi),
      beats: Math.max(...group.map((n) => n.beats)),
      fingers: group.some((n) => n.finger)
        ? group.map((n) => n.finger ?? 0)
        : undefined,
      hand: group[0].hand,
      hands: group.some((n) => n.hand !== group[0].hand) ? group.map((n) => n.hand) : undefined,
      at: Math.max(0, onset),
      bar: group[0].bar,
    });
  }

  return steps;
}

function toMidi(pitch: Element): number {
  const step = pitch.querySelector("step")?.textContent?.trim().toUpperCase();
  const octave = num(pitch.querySelector("octave")) ?? 4;
  const alter = num(pitch.querySelector("alter")) ?? 0;
  const semitone = STEP_SEMITONES[step ?? "C"] ?? 0;
  return (octave + 1) * 12 + semitone + alter;
}

function keyName(root: Element): string {
  const fifths = num(root.querySelector("key > fifths"));
  if (fifths == null) return "";
  const major = [
    "C♭", "G♭", "D♭", "A♭", "E♭", "B♭", "F",
    "C",
    "G", "D", "A", "E", "B", "F♯", "C♯",
  ];
  const idx = fifths + 7;
  return idx >= 0 && idx < major.length ? `${major[idx]} major` : "";
}

function num(node: Element | null): number | undefined {
  if (!node?.textContent) return undefined;
  const v = parseFloat(node.textContent);
  return Number.isFinite(v) ? v : undefined;
}

function textOf(root: Element, selector: string): string | undefined {
  const t = root.querySelector(selector)?.textContent?.trim();
  return t || undefined;
}
