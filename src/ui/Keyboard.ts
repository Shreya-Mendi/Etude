import { fullNoteName, isBlackKey, noteName } from "../music/notes";

/**
 * The keyboard is rendered flat and face-on in SVG rather than in 3D.
 *
 * A perspective keyboard demos beautifully and teaches badly: foreshortening
 * makes the black keys ambiguous at the back, and a "press this one" highlight
 * ends up occluded by whatever hand model is in front of it. The one surface
 * that must never be ambiguous is this one. The 3D budget is spent on the
 * room around it instead.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

const WHITE_W = 40;
const WHITE_H = 190;
const BLACK_W = 24;
const BLACK_H = 118;
const FELT_H = 7;
const CASE_H = 14;

export type KeyState = "idle" | "target" | "pressed" | "correct" | "wrong";

interface KeyNode {
  midi: number;
  black: boolean;
  group: SVGGElement;
  shape: SVGRectElement;
  label: SVGTextElement | null;
  finger: SVGGElement | null;
  fingerText: SVGTextElement | null;
  state: KeyState;
}

export interface KeyboardOptions {
  /** Lowest MIDI note shown. Snapped down to the nearest C. */
  lo?: number;
  /** Highest MIDI note shown. Snapped up to the nearest B. */
  hi?: number;
  /** Print note names on the white keys. */
  labels?: boolean;
}

export class Keyboard {
  private svg: SVGSVGElement;
  private keys = new Map<number, KeyNode>();
  private targets = new Map<number, number | undefined>(); // midi -> finger
  private targetHands = new Map<number, "left" | "right">();
  private pressed = new Set<number>();
  private lo: number;
  private hi: number;
  private showLabels: boolean;
  private widthUnits = 1;

  constructor(container: HTMLElement, options: KeyboardOptions = {}) {
    // Snap to whole octaves so the keyboard never starts or ends mid-group.
    this.lo = snapDownToC(options.lo ?? 48);
    this.hi = snapUpToB(options.hi ?? 84);
    this.showLabels = options.labels ?? true;

    this.svg = document.createElementNS(SVG_NS, "svg");
    this.svg.setAttribute("class", "keyboard");
    this.svg.setAttribute("role", "img");
    this.svg.setAttribute(
      "aria-label",
      `Piano keyboard, ${fullNoteName(this.lo)} to ${fullNoteName(this.hi)}`,
    );
    container.appendChild(this.svg);

    this.build();
  }

  // -- public API ----------------------------------------------------------

  /** Notes the learner should play next, with optional fingering. */
  setTargets(midi: number[], fingers?: number[], hands?: Array<"left" | "right">): void {
    this.targets.clear();
    this.targetHands.clear();
    midi.forEach((m, i) => {
      this.targets.set(m, fingers?.[i]);
      if (hands?.[i]) this.targetHands.set(m, hands[i]);
    });
    this.refresh();
  }

  /** Notes currently sounding, from whichever NoteInput is active. */
  setPressed(midi: Iterable<number>): void {
    this.pressed = new Set(midi);
    this.refresh();
  }

  clearTargets(): void {
    this.targets.clear();
    this.targetHands.clear();
    this.refresh();
  }

  setLabels(on: boolean): void {
    this.showLabels = on;
    for (const key of this.keys.values()) {
      if (key.label) key.label.style.display = on ? "" : "none";
    }
  }

  /**
   * Where a key sits on screen, as a fraction of the keyboard's width, so a
   * canvas drawn above it can line notes up without knowing SVG internals.
   * Black keys are narrower and offset; both are reported as drawn.
   */
  keySpan(midi: number): { x: number; w: number; black: boolean } | null {
    const key = this.keys.get(midi);
    if (!key) return null;
    const total = this.widthUnits;
    return {
      x: parseFloat(key.shape.getAttribute("x") ?? "0") / total,
      w: parseFloat(key.shape.getAttribute("width") ?? "0") / total,
      black: key.black,
    };
  }

  get range(): { lo: number; hi: number } {
    return { lo: this.lo, hi: this.hi };
  }

  /** A brief bloom on a correctly-struck key. Purely decorative. */
  celebrate(midi: number): void {
    const key = this.keys.get(midi);
    if (!key) return;
    key.group.classList.remove("is-bloom");
    // Force reflow so the animation restarts on repeated notes.
    void key.group.getBoundingClientRect();
    key.group.classList.add("is-bloom");
  }

  // -- construction --------------------------------------------------------

  private build(): void {
    const whites: number[] = [];
    for (let m = this.lo; m <= this.hi; m++) if (!isBlackKey(m)) whites.push(m);

    const width = whites.length * WHITE_W;
    this.widthUnits = width;
    const height = CASE_H + FELT_H + WHITE_H;
    this.svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    this.svg.setAttribute("preserveAspectRatio", "xMidYMid meet");

    this.svg.appendChild(this.defs());

    // Case and felt: the dark strip and red baize you see at the back of an
    // upright. Cheap detail, does a lot of the period work.
    const caseRect = rect(0, 0, width, CASE_H, "kb-case");
    const felt = rect(0, CASE_H, width, FELT_H, "kb-felt");
    this.svg.append(caseRect, felt);

    const keyTop = CASE_H + FELT_H;
    const whiteLayer = document.createElementNS(SVG_NS, "g");
    const blackLayer = document.createElementNS(SVG_NS, "g");

    const whiteIndex = new Map<number, number>();
    whites.forEach((m, i) => whiteIndex.set(m, i));

    for (let m = this.lo; m <= this.hi; m++) {
      const black = isBlackKey(m);
      const g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", `kb-key ${black ? "is-black" : "is-white"}`);
      g.dataset.midi = String(m);

      let shape: SVGRectElement;
      let label: SVGTextElement | null = null;

      if (black) {
        // Every black key's immediate lower neighbour is a white key, so the
        // boundary to centre on is just after that white key.
        const x = (whiteIndex.get(m - 1)! + 1) * WHITE_W - BLACK_W / 2;
        shape = rect(x, keyTop, BLACK_W, BLACK_H, "kb-shape");
        shape.setAttribute("rx", "3");
      } else {
        const x = whiteIndex.get(m)! * WHITE_W;
        shape = rect(x + 0.5, keyTop, WHITE_W - 1, WHITE_H, "kb-shape");
        shape.setAttribute("rx", "3");

        label = text(
          x + WHITE_W / 2,
          keyTop + WHITE_H - 16,
          noteName(m),
          "kb-label",
        );
        // Cs get their octave so the learner can orient on the keyboard.
        if (m % 12 === 0) {
          label.textContent = fullNoteName(m);
          label.classList.add("is-anchor");
        }
        if (!this.showLabels) label.style.display = "none";
      }

      g.appendChild(shape);
      if (label) g.appendChild(label);

      // Fingering badge, hidden until this key becomes a target.
      const cx = black
        ? (whiteIndex.get(m - 1)! + 1) * WHITE_W
        : whiteIndex.get(m)! * WHITE_W + WHITE_W / 2;
      const cy = keyTop + (black ? BLACK_H - 26 : WHITE_H - 52);
      const fingerGroup = document.createElementNS(SVG_NS, "g");
      fingerGroup.setAttribute("class", "kb-finger");
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", String(cx));
      circle.setAttribute("cy", String(cy));
      circle.setAttribute("r", "11");
      const fingerText = text(cx, cy + 4.5, "", "kb-finger-num");
      fingerGroup.append(circle, fingerText);
      g.appendChild(fingerGroup);

      (black ? blackLayer : whiteLayer).appendChild(g);

      this.keys.set(m, {
        midi: m,
        black,
        group: g,
        shape,
        label,
        finger: fingerGroup,
        fingerText,
        state: "idle",
      });
    }

    // Black keys must paint over white ones.
    this.svg.append(whiteLayer, blackLayer);
  }

  private defs(): SVGDefsElement {
    const defs = document.createElementNS(SVG_NS, "defs");
    defs.innerHTML = `
      <linearGradient id="kb-ivory" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"   stop-color="var(--key-white)"/>
        <stop offset="82%"  stop-color="var(--key-white)"/>
        <stop offset="100%" stop-color="var(--key-white-shade)"/>
      </linearGradient>
      <linearGradient id="kb-ebony" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%"   stop-color="var(--key-black-lit)"/>
        <stop offset="70%"  stop-color="var(--key-black)"/>
        <stop offset="100%" stop-color="var(--key-black)"/>
      </linearGradient>
      <filter id="kb-glow" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="5" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
    `;
    return defs;
  }

  // -- state ---------------------------------------------------------------

  private refresh(): void {
    for (const key of this.keys.values()) {
      const isTarget = this.targets.has(key.midi);
      const isPressed = this.pressed.has(key.midi);

      let state: KeyState = "idle";
      if (isTarget && isPressed) state = "correct";
      else if (isTarget) state = "target";
      else if (isPressed) state = "wrong";

      if (state !== key.state) {
        key.group.classList.remove(
          "is-idle",
          "is-target",
          "is-pressed",
          "is-correct",
          "is-wrong",
        );
        key.group.classList.add(`is-${state}`);
        key.state = state;
      }
      key.group.classList.toggle("is-left-hand", this.targetHands.get(key.midi) === "left");

      const finger = this.targets.get(key.midi);
      if (isTarget && finger != null && key.fingerText) {
        key.fingerText.textContent = String(finger);
        key.finger!.classList.add("is-shown");
      } else {
        key.finger?.classList.remove("is-shown");
      }
    }
  }
}

// -- helpers ---------------------------------------------------------------

function rect(
  x: number,
  y: number,
  w: number,
  h: number,
  cls: string,
): SVGRectElement {
  const r = document.createElementNS(SVG_NS, "rect");
  r.setAttribute("x", String(x));
  r.setAttribute("y", String(y));
  r.setAttribute("width", String(w));
  r.setAttribute("height", String(h));
  r.setAttribute("class", cls);
  return r;
}

function text(
  x: number,
  y: number,
  content: string,
  cls: string,
): SVGTextElement {
  const t = document.createElementNS(SVG_NS, "text");
  t.setAttribute("x", String(x));
  t.setAttribute("y", String(y));
  t.setAttribute("text-anchor", "middle");
  t.setAttribute("class", cls);
  t.textContent = content;
  return t;
}

function snapDownToC(midi: number): number {
  return midi - (((midi % 12) + 12) % 12);
}

function snapUpToB(midi: number): number {
  const pc = ((midi % 12) + 12) % 12;
  return midi + (11 - pc);
}
