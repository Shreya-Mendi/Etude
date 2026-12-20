import { handOfNote, type Step } from "../music/lessons";
import { diatonicStep, isBlackKey, noteName } from "../music/notes";

/**
 * The music book: a phrase drawn on the open pages, note by note.
 *
 * Every note of the page is printed faint. As the learner plays, each one
 * settles into ink with a warm glow; the note they are on carries a soft
 * blue halo; a wrong note flashes the expected one red. When the phrase is
 * done, the page turns. This is the "sheet music that tells you which key"
 * from the original brief, drawn on canvas over a painted book.
 *
 * Layout is deliberately plain: one system per page, bars split evenly
 * between the left and right page, treble staff always, bass staff when the
 * phrase has left-hand notes. Flags instead of beams; no rests, because the
 * step data has none; no ties, because the importer already folded them.
 */

export interface SheetOptions {
  keySignature?: string;
  beatsPerBar?: number;
}

type NoteState = "ghost" | "current" | "played" | "wrong";

interface Placed {
  index: number;
  midi: number;
  x: number;
  y: number;
  staff: "treble" | "bass";
  beats: number;
  finger?: number;
  accidental: "" | "♯" | "♭" | "♮";
}

const SHARPS_FOR: Record<string, number> = {
  C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, "F♯": 6, "C♯": 7,
  F: -1, "B♭": -2, "E♭": -3, "A♭": -4, "D♭": -5, "G♭": -6, "C♭": -7,
};
// Relative minors share the signature of their major a minor third up.
const MINOR_TO_MAJOR: Record<string, string> = {
  A: "C", E: "G", B: "D", "F♯": "A", "C♯": "E", "G♯": "B", "D♯": "F♯",
  D: "F", G: "B♭", C: "E♭", F: "A♭", "B♭": "D♭", "E♭": "G♭",
};
const SHARP_ORDER = ["F", "C", "G", "D", "A", "E", "B"];
const FLAT_ORDER = ["B", "E", "A", "D", "G", "C", "F"];

export function fifthsOf(keySignature: string): number {
  const m = keySignature.trim().match(/^([A-G][♯♭#b]?)\s*(major|minor)?/i);
  if (!m) return 0;
  let tonic = m[1].replace("#", "♯").replace("b", "♭");
  if ((m[2] ?? "").toLowerCase() === "minor") tonic = MINOR_TO_MAJOR[tonic] ?? tonic;
  return SHARPS_FOR[tonic] ?? 0;
}

export class Sheet {
  private ctx: CanvasRenderingContext2D;
  private steps: Step[] = [];
  private placed: Placed[] = [];
  private state = new Map<number, NoteState>();
  private current = -1;
  private fifths = 0;
  private beatsPerBar = 4;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private glow = new Map<number, number>(); // index -> glow time (ms) when it settled
  private flash = 0; // time of last wrong flash
  private raf = 0;
  private night = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    this.resize();
    window.addEventListener("resize", this.resize);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
  }

  setNight(on: boolean): void {
    this.night = on;
    this.draw();
  }

  /** A fresh page: the phrase's steps, all faint. */
  setPage(steps: Step[], options: SheetOptions = {}): void {
    this.steps = steps;
    this.fifths = fifthsOf(options.keySignature ?? "");
    this.beatsPerBar = options.beatsPerBar ?? 4;
    this.state.clear();
    this.glow.clear();
    this.current = -1;
    this.layout();
    this.draw();
  }

  setCurrent(index: number): void {
    if (this.current >= 0 && this.state.get(this.current) === "current") {
      this.state.set(this.current, "ghost");
    }
    this.current = index;
    if (this.state.get(index) !== "played") this.state.set(index, "current");
    this.draw();
  }

  markPlayed(index: number): void {
    this.state.set(index, "played");
    this.glow.set(index, performance.now());
    this.animate();
  }

  markWrong(): void {
    this.flash = performance.now();
    this.animate();
  }

  /** The page as an image, for the turn animation. */
  snapshot(): string {
    return this.canvas.toDataURL("image/png");
  }

  // -- layout ----------------------------------------------------------------

  private resize = () => {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.layout();
    this.draw();
  };

  /** Staff geometry for one page half. */
  private pageBox(side: 0 | 1) {
    // The painted book: two pages with a spine in the middle. These fractions
    // were read off book.png and leave a margin inside each page.
    const w = this.width;
    const h = this.height;
    const inner = { left: w * 0.155, right: w * 0.86, top: h * 0.2, bottom: h * 0.84 };
    const spine = w * 0.5;
    const gap = w * 0.05;
    const left = side === 0 ? inner.left : spine + gap;
    const right = side === 0 ? spine - gap : inner.right;
    return { left, right, top: inner.top, bottom: inner.bottom };
  }

  private hasBass(): boolean {
    return this.steps.some((s) => s.midi.some((_, k) => handOfNote(s, k) === "left"));
  }

  private layout(): void {
    this.placed = [];
    if (this.steps.length === 0) return;

    const firstBar = this.steps[0].bar ?? 0;
    const lastBar = this.steps[this.steps.length - 1].bar ?? firstBar;
    const bars: number[] = [];
    for (let b = firstBar; b <= lastBar; b++) bars.push(b);
    const perPage = Math.ceil(bars.length / 2);
    const pageOf = (bar: number) => (bar - firstBar < perPage ? 0 : 1) as 0 | 1;

    // Each bar gets an equal slice of its page, after the clef, key and time.
    const lead = this.leadWidth();
    const slot = (bar: number) => {
      const side = pageOf(bar);
      const box = this.pageBox(side);
      const onPage = side === 0 ? bars.slice(0, perPage) : bars.slice(perPage);
      const i = onPage.indexOf(bar);
      const usable = box.right - box.left - lead;
      const bw = usable / Math.max(1, onPage.length);
      return { x0: box.left + lead + i * bw, x1: box.left + lead + (i + 1) * bw, box };
    };

    const space = this.staffSpace();
    const trebleTop = (box: { top: number }) => box.top + space * 3.5;
    const bassTop = (box: { top: number }) => trebleTop(box) + space * 4 + space * 5;

    for (let i = 0; i < this.steps.length; i++) {
      const step = this.steps[i];
      const bar = step.bar ?? firstBar;
      const { x0, x1, box } = slot(bar);
      const at = (step.at ?? 0) - bar * this.beatsPerBar;
      const frac = Math.max(0, Math.min(0.95, at / this.beatsPerBar));
      const x = x0 + (x1 - x0) * (0.08 + frac * 0.9);

      step.midi.forEach((midi, k) => {
        const staff: "treble" | "bass" = handOfNote(step, k) === "left" ? "bass" : "treble";
        const top = staff === "treble" ? trebleTop(box) : bassTop(box);
        // Diatonic steps from the staff's reference line: treble's bottom
        // line is E4 (step 2 from middle C), bass's bottom line is G2.
        const ref = staff === "treble" ? diatonicStep(64) : diatonicStep(43);
        const d = diatonicStep(midi) - ref;
        const y = top + space * 4 - (d * space) / 2;
        this.placed.push({
          index: i,
          midi,
          x,
          y,
          staff,
          beats: step.beats,
          finger: step.fingers?.[k],
          accidental: this.accidentalFor(midi),
        });
      });
    }
  }

  /** Horizontal room taken by clef, key signature and time signature. */
  private leadWidth(): number {
    const space = this.staffSpace();
    return space * (3.4 + Math.abs(this.fifths) * 0.85 + 3.4);
  }

  private staffSpace(): number {
    const base = Math.max(5, Math.min(10, this.height / (this.hasBass() ? 29 : 20)));
    if (this.steps.length === 0) return base;
    // Shrink until the densest bar's noteheads fit side by side.
    const counts = new Map<number, number>();
    for (const st of this.steps) counts.set(st.bar ?? 0, (counts.get(st.bar ?? 0) ?? 0) + 1);
    const densest = Math.max(...counts.values());
    const barsPerPage = Math.max(1, Math.ceil(counts.size / 2));
    const pageWidth = this.pageBox(0).right - this.pageBox(0).left;
    const barWidth = (pageWidth - base * 7) / barsPerPage;
    const fit = barWidth / (densest * 1.55);
    return Math.max(4, Math.min(base, fit));
  }

  /** Does this pitch need an accidental printed, given the key signature? */
  private accidentalFor(midi: number): "" | "♯" | "♭" | "♮" {
    const pc = ((midi % 12) + 12) % 12;
    const letters = ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"];
    const black = isBlackKey(midi);
    const letter = letters[pc];
    const inKey =
      this.fifths > 0
        ? SHARP_ORDER.slice(0, this.fifths)
        : FLAT_ORDER.slice(0, -this.fifths);
    if (black) {
      // Spelled as a sharp of the letter below, unless the key uses flats.
      if (this.fifths < 0) {
        const above = letters[(pc + 1) % 12];
        return inKey.includes(above) ? "" : "♭";
      }
      return inKey.includes(letter) ? "" : "♯";
    }
    // A white key whose letter is altered by the signature needs a natural.
    return inKey.includes(letter) ? "♮" : "";
  }

  // -- drawing ---------------------------------------------------------------

  private animate(): void {
    cancelAnimationFrame(this.raf);
    const loop = () => {
      this.draw();
      const now = performance.now();
      const glowing = [...this.glow.values()].some((t) => now - t < 900);
      if (glowing || now - this.flash < 500) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private draw(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    if (this.steps.length === 0) return;

    const ink = this.night ? "#2b2118" : "#33291e";
    const faint = this.night ? "rgba(70, 58, 44, 0.38)" : "rgba(51, 41, 30, 0.3)";
    const space = this.staffSpace();
    const now = performance.now();

    for (const side of [0, 1] as const) {
      const box = this.pageBox(side);
      this.drawStaff(box, box.top + space * 3.5, space, "treble", ink);
      if (this.hasBass()) this.drawStaff(box, box.top + space * 3.5 + space * 9, space, "bass", ink);
    }

    // Bar lines.
    const firstBar = this.steps[0].bar ?? 0;
    const lastBar = this.steps[this.steps.length - 1].bar ?? firstBar;
    const bars = lastBar - firstBar + 1;
    const perPage = Math.ceil(bars / 2);
    for (let b = 0; b < bars; b++) {
      const side = (b < perPage ? 0 : 1) as 0 | 1;
      const box = this.pageBox(side);
      const onPage = side === 0 ? perPage : bars - perPage;
      const i = side === 0 ? b : b - perPage;
      const lead = this.leadWidth();
      const usable = box.right - box.left - lead;
      const x = box.left + lead + ((i + 1) * usable) / onPage;
      const top = box.top + space * 3.5;
      const bottom = this.hasBass() ? top + space * 13 : top + space * 4;
      ctx.strokeStyle = ink;
      ctx.lineWidth = i === onPage - 1 && side === 1 ? 2.2 : 1;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }

    // Notes.
    ctx.font = `${space * 2.6}px "Noto Music", serif`;
    for (const n of this.placed) {
      const st = this.state.get(n.index) ?? "ghost";
      const settled = this.glow.get(n.index);
      const glowAge = settled === undefined ? Infinity : now - settled;
      const isCurrent = st === "current";
      const flashing = isCurrent && now - this.flash < 420;

      // Ledger lines.
      const staffTop =
        n.staff === "treble"
          ? this.pageBox(0).top + space * 3.5
          : this.pageBox(0).top + space * 3.5 + space * 9;
      const staffBottom = staffTop + space * 4;
      ctx.strokeStyle = st === "ghost" ? faint : ink;
      ctx.lineWidth = 1;
      for (let ly = staffTop - space; ly >= n.y - 0.1; ly -= space) this.ledger(n.x, ly, space);
      for (let ly = staffBottom + space; ly <= n.y + 0.1; ly += space) this.ledger(n.x, ly, space);

      // Halo.
      if (flashing) {
        this.halo(n.x, n.y, space * 2.2, "rgba(255, 106, 106, 0.55)");
      } else if (isCurrent) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 420);
        this.halo(n.x, n.y, space * (1.8 + pulse * 0.5), "rgba(120, 180, 255, 0.5)");
      } else if (glowAge < 900) {
        const k = 1 - glowAge / 900;
        this.halo(n.x, n.y, space * (1.6 + k * 1.6), `rgba(226, 185, 106, ${0.65 * k})`);
      }

      const color = st === "ghost" ? faint : flashing ? "#c0392b" : ink;
      this.note(n, space, color);

      if (n.accidental) {
        ctx.fillStyle = color;
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.font = `${space * 2.4}px "Noto Music", serif`;
        ctx.fillText(n.accidental, n.x - space * 0.9, n.y);
      }
      if (n.finger && (isCurrent || st === "played")) {
        ctx.fillStyle = color;
        ctx.textAlign = "center";
        ctx.textBaseline = "alphabetic";
        ctx.font = `${space * 1.5}px "Cormorant Garamond", serif`;
        ctx.fillText(String(n.finger), n.x, n.y - space * 2.4);
      }
    }

    // Letter names under each staff, one line per step, so the page can be
    // read without knowing notation yet. Right hand under the treble staff,
    // left hand under the bass staff.
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = `${space * 1.25}px "Cormorant Garamond", serif`;
    const byStep = new Map<number, Placed[]>();
    for (const n of this.placed) (byStep.get(n.index) ?? byStep.set(n.index, []).get(n.index)!).push(n);
    // One baseline per staff, under its lowest note on the page, so the
    // letters read as a row rather than bobbing with the notes.
    const baseline = (staff: "treble" | "bass") => {
      const top =
        staff === "treble"
          ? this.pageBox(0).top + space * 3.5
          : this.pageBox(0).top + space * 3.5 + space * 9;
      const lowest = Math.max(top + space * 4, ...this.placed.filter((n) => n.staff === staff).map((n) => n.y));
      return lowest + space * 2.1;
    };
    const rows = { treble: baseline("treble"), bass: baseline("bass") };
    for (const [index, notes] of byStep) {
      const st = this.state.get(index) ?? "ghost";
      ctx.fillStyle = st === "ghost" ? faint : ink;
      for (const staff of ["treble", "bass"] as const) {
        const own = notes.filter((n) => n.staff === staff);
        if (own.length === 0) continue;
        const label = own
          .slice()
          .sort((a, b) => a.midi - b.midi)
          .map((n) => noteName(n.midi))
          .join("\u2009");
        ctx.fillText(label, own[0].x, rows[staff]);
      }
    }
  }

  private drawStaff(
    box: { left: number; right: number },
    top: number,
    space: number,
    clef: "treble" | "bass",
    ink: string,
  ) {
    const ctx = this.ctx;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.75;
    for (let i = 0; i < 5; i++) {
      const y = top + i * space;
      ctx.beginPath();
      ctx.moveTo(box.left, y);
      ctx.lineTo(box.right, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Clef from Noto Music: U+1D11E treble, U+1D122 bass.
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    if (clef === "treble") {
      ctx.font = `${space * 4.1}px "Noto Music", serif`;
      ctx.fillText("\u{1D11E}", box.left + space * 0.3, top + space * 3);
    } else {
      ctx.font = `${space * 3.6}px "Noto Music", serif`;
      ctx.fillText("\u{1D122}", box.left + space * 0.3, top + space * 2.95);
    }

    // Key signature.
    const n = Math.abs(this.fifths);
    const order = this.fifths > 0 ? SHARP_ORDER : FLAT_ORDER;
    // Line positions (in half-spaces from the top line) for each accidental
    // in the conventional order, treble then bass.
    const sharpPos = clef === "treble" ? [0, 3, -1, 2, 5, 1, 4] : [2, 5, 1, 4, 7, 3, 6];
    const flatPos = clef === "treble" ? [4, 1, 5, 2, 6, 3, 7] : [6, 3, 7, 4, 8, 5, 9];
    ctx.font = `${space * 2.2}px "Noto Music", serif`;
    ctx.textBaseline = "middle";
    for (let i = 0; i < n; i++) {
      const pos = (this.fifths > 0 ? sharpPos : flatPos)[i];
      const y = top + (pos * space) / 2;
      ctx.fillText(this.fifths > 0 ? "♯" : "♭", box.left + space * 3.4 + i * space * 0.85, y);
      void order;
    }

    // Time signature.
    ctx.font = `bold ${space * 2}px "Cinzel", serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    const tx = box.left + space * 3.6 + n * space * 0.85 + space * 1.2;
    ctx.fillText(String(this.beatsPerBar), tx, top + space * 1.9);
    ctx.fillText("4", tx, top + space * 3.95);
  }

  private ledger(x: number, y: number, space: number) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(x - space * 0.95, y);
    ctx.lineTo(x + space * 0.95, y);
    ctx.stroke();
  }

  private halo(x: number, y: number, r: number, color: string) {
    const ctx = this.ctx;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  private note(n: Placed, space: number, color: string) {
    const ctx = this.ctx;
    const b = n.beats;
    const hollow = b >= 2;
    const stem = b < 4;
    const flags = b < 1 ? (b < 0.5 ? 2 : 1) : 0;
    const dotted = Math.abs(b - 1.5) < 1e-6 || Math.abs(b - 0.75) < 1e-6 || Math.abs(b - 3) < 1e-6;

    // Head: a slightly tilted ellipse, the way engraved noteheads sit.
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(-0.35);
    ctx.beginPath();
    ctx.ellipse(0, 0, space * 0.62, space * 0.44, 0, 0, Math.PI * 2);
    ctx.restore();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    if (hollow) ctx.stroke();
    else ctx.fill();

    if (stem) {
      // Stem up below the middle line, down above it.
      const staffMid = n.staff === "treble"
        ? this.pageBox(0).top + space * 5.5
        : this.pageBox(0).top + space * 3.5 + space * 9 + space * 2;
      const up = n.y >= staffMid;
      const sx = up ? n.x + space * 0.58 : n.x - space * 0.58;
      const sy = up ? n.y - space * 3.3 : n.y + space * 3.3;
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(sx, n.y);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      for (let f = 0; f < flags; f++) {
        const fy = sy + (up ? 1 : -1) * f * space * 0.8;
        ctx.beginPath();
        ctx.moveTo(sx, fy);
        ctx.bezierCurveTo(
          sx + space * 0.2, fy + (up ? 1 : -1) * space * 0.8,
          sx + space * 1.1, fy + (up ? 1 : -1) * space * 1.1,
          sx + space * 0.6, fy + (up ? 1 : -1) * space * 2.1,
        );
        ctx.bezierCurveTo(
          sx + space * 0.9, fy + (up ? 1 : -1) * space * 1.3,
          sx + space * 0.3, fy + (up ? 1 : -1) * space * 1.1,
          sx, fy + (up ? 1 : -1) * space * 0.5,
        );
        ctx.fill();
      }
    }
    if (dotted) {
      ctx.beginPath();
      ctx.arc(n.x + space * 0.95, n.y - space * 0.2, space * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
