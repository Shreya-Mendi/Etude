import * as THREE from "three";
import { handOfNote, type Step } from "../music/lessons";
import type { Keyboard } from "./Keyboard";

/**
 * The river: upcoming notes falling onto the keys.
 *
 * Each note is a glowing bar whose length is its duration, in the column of
 * the key it lands on. The river is driven by position, not by the clock —
 * it flows when the learner plays the current step, and waits with the next
 * note resting on the key edge when they don't. That is what keeps a
 * beginner from being dropped for hesitating, and it's what makes "what do
 * I press now" unambiguous: the bar touching the keys.
 *
 * Cost: one orthographic scene, one draw per visible bar, and a small
 * additive particle pool. The glow is drawn by the bar's own shader as a
 * halo around a rounded rectangle, so there is no post-processing pass at
 * all — a full-screen bloom costs more than everything else here combined.
 */

export interface RiverOptions {
  /** Beats visible above the key edge. */
  lookahead?: number;
  /** Pixels of river height per beat, before scaling to fit the lookahead. */
  colors?: { right: number; left: number; hit: number; miss: number };
}

interface Bar {
  step: Step;
  index: number;
  mesh: THREE.Mesh;
  midi: number;
  hand: "left" | "right";
}

const COLORS = {
  right: 0xbfe6ff, // cool moonlight for the right hand
  left: 0xffd38a, // warm lamplight for the left
  hit: 0xd9fff1,
  miss: 0xff6a6a,
};

/** Pixels of halo drawn around each bar, on every side. */
const HALO = 22;

const BAR_SHADER = {
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uColor;
    uniform vec2 uSize;      // bar size in pixels, without the halo
    uniform float uHalo;     // halo width in pixels
    uniform float uBright;   // 1 = ordinary, >1 = about to be played
    uniform float uAlpha;
    varying vec2 vUv;

    // Signed distance to a rounded rectangle, in pixels.
    float roundedBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    }

    void main() {
      vec2 full = uSize + 2.0 * uHalo;
      vec2 p = (vUv - 0.5) * full;
      float r = min(uSize.x, uSize.y) * 0.42;
      float d = roundedBox(p, uSize * 0.5, r);

      // Body: crisp edge, lighter core so it reads as lit from within.
      float body = 1.0 - smoothstep(-1.0, 0.5, d);
      float core = 1.0 - smoothstep(-min(uSize.x, uSize.y) * 0.45, 0.0, d);
      vec3 bodyCol = mix(uColor, vec3(1.0), core * 0.75) * uBright;

      // Halo: falls off with distance outside the edge. Additive, so where
      // bars overlap the glow adds rather than occludes.
      float halo = exp(-max(d, 0.0) / (uHalo * 0.38)) * (1.0 - body);
      vec3 haloCol = uColor * halo * 0.9 * uBright;

      vec3 col = bodyCol * body + haloCol;
      float a = max(body, halo * 0.9) * uAlpha;
      if (a < 0.004) discard;
      gl_FragColor = vec4(col * uAlpha, a);
    }
  `,
};

export class River {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);
  private bars: Bar[] = [];
  private pool: THREE.Mesh[] = [];
  private geometry = new THREE.PlaneGeometry(1, 1);

  private particles: THREE.Points;
  private pPos: Float32Array;
  private pVel: Float32Array;
  private pLife: Float32Array;
  private pColor: Float32Array;
  private pCursor = 0;
  private readonly P_COUNT = 420;

  private width = 1;
  private height = 1;
  private pxPerBeat = 80;
  private lookahead: number;

  /** Beat position the river is showing, eased toward `target`. */
  private shown = 0;
  private target = 0;
  private currentIndex = 0;

  private raf = 0;
  private running = false;
  private lastT = 0;
  private reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private steps: Step[] = [];
  private keyboard: Keyboard | null = null;
  private keyXCache = new Map<number, { x: number; w: number; black: boolean }>();

  /** Frame time, ms, exponentially smoothed. Read it to keep the budget honest. */
  frameMs = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    options: RiverOptions = {},
  ) {
    this.lookahead = options.lookahead ?? 4;

    // Particles: one pool, recycled. Additive points on a dark ground read as
    // sparks without any texture.
    this.pPos = new Float32Array(this.P_COUNT * 3);
    this.pVel = new Float32Array(this.P_COUNT * 3);
    this.pLife = new Float32Array(this.P_COUNT);
    this.pColor = new Float32Array(this.P_COUNT * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(this.pColor, 3));
    g.setAttribute("life", new THREE.BufferAttribute(this.pLife, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
      vertexShader: /* glsl */ `
        attribute float life;
        varying float vLife;
        varying vec3 vColor;
        void main() {
          vLife = life;
          vColor = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = (2.0 + 5.0 * life) * ${Math.min(window.devicePixelRatio, 2).toFixed(1)};
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying vec3 vColor;
        void main() {
          if (vLife <= 0.0) discard;
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          float a = pow(1.0 - r * 2.0, 1.6) * vLife;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });
    this.particles = new THREE.Points(g, m);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  /** Attach to the keyboard whose columns the bars should follow. */
  mount(keyboard: Keyboard): boolean {
    this.keyboard = keyboard;
    this.keyXCache.clear();
    if (this.renderer) return true;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        antialias: false,
        powerPreference: "high-performance",
      });
    } catch {
      return false; // No WebGL: the keyboard alone still teaches.
    }
    // Glows are soft; a device pixel ratio above 1.25 buys nothing visible
    // here and doubles the fill cost on a retina screen.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = true;

    this.resize();
    window.addEventListener("resize", this.resize);
    this.start();
    return true;
  }

  setSteps(steps: Step[]): void {
    this.steps = steps;
    for (const b of this.bars) this.release(b.mesh);
    this.bars = [];
    this.currentIndex = 0;
    this.shown = this.target = steps[0]?.at ?? 0;
    this.rebuild();
  }

  /** The step the learner is on. The river eases so it rests on the keys. */
  setCurrent(index: number): void {
    this.currentIndex = index;
    const step = this.steps[index];
    if (step) this.target = step.at ?? 0;
    this.rebuild();
  }

  /** On the clock: the river is at this beat, no easing, no waiting. */
  setBeat(beat: number, index: number): void {
    if (index !== this.currentIndex) {
      this.currentIndex = index;
      this.rebuild();
    }
    this.target = beat;
    this.shown = beat;
    this.layout();
  }

  /** Sparks at the key: a correct note. */
  hit(midi: number): void {
    this.burst(midi, COLORS.hit, 26, 1);
  }

  /** A dull red puff: a wrong note. */
  miss(midi: number): void {
    this.burst(midi, COLORS.miss, 12, 0.5);
  }

  setReduced(on: boolean): void {
    this.reduced = on;
  }

  dispose(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.renderer?.dispose();
    this.renderer = null;
  }

  // -- internals -----------------------------------------------------------

  private resize = () => {
    if (!this.renderer) return;
    const rect = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.left = 0;
    this.camera.right = this.width;
    this.camera.top = this.height;
    this.camera.bottom = 0;
    this.camera.updateProjectionMatrix();
    this.pxPerBeat = this.height / this.lookahead;
    this.keyXCache.clear();
    this.rebuild();
  };

  private keyX(midi: number) {
    let span = this.keyXCache.get(midi);
    if (!span && this.keyboard) {
      const s = this.keyboard.keySpan(midi);
      if (s) {
        span = s;
        this.keyXCache.set(midi, s);
      }
    }
    return span ?? null;
  }

  private acquire(): THREE.Mesh {
    const m = this.pool.pop();
    if (m) {
      m.visible = true;
      return m;
    }
    const mat = new THREE.ShaderMaterial({
      ...BAR_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(COLORS.right) },
        uSize: { value: new THREE.Vector2(10, 10) },
        uHalo: { value: HALO },
        uBright: { value: 1 },
        uAlpha: { value: 1 },
      },
    });
    const mesh = new THREE.Mesh(this.geometry, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private release(m: THREE.Mesh): void {
    m.visible = false;
    this.pool.push(m);
  }

  /** Which steps are near enough to draw. Called on step change and resize. */
  private rebuild(): void {
    for (const b of this.bars) this.release(b.mesh);
    this.bars = [];
    if (!this.keyboard) return;

    const from = Math.max(0, this.currentIndex - 2);
    const horizon = this.target + this.lookahead + 2;
    for (let i = from; i < this.steps.length; i++) {
      const step = this.steps[i];
      const at = step.at ?? 0;
      if (at > horizon) break;
      for (let k = 0; k < step.midi.length; k++) {
        const midi = step.midi[k];
        if (!this.keyX(midi)) continue;
        const mesh = this.acquire();
        const mat = mesh.material as THREE.ShaderMaterial;
        const hand = handOfNote(step, k);
        (mat.uniforms.uColor.value as THREE.Color).set(hand === "left" ? COLORS.left : COLORS.right);
        this.bars.push({ step, index: i, mesh, midi, hand });
      }
    }
    this.layout();
  }

  private layout(): void {
    for (const b of this.bars) {
      const span = this.keyX(b.midi)!;
      const at = b.step.at ?? 0;
      // Long held notes are drawn no taller than two beats; past that the
      // bar is a column and reads as a wall, not a note.
      const beats = Math.min(2, Math.max(0.25, b.step.beats));
      const x = span.x * this.width;
      const w = span.w * this.width;
      const inset = span.black ? 3 : 7;
      const barW = Math.max(6, w - inset * 2);
      const barH = Math.max(10, beats * this.pxPerBeat - 6);
      // Beat distance from what the learner is on, in pixels above the keys.
      const yBottom = (at - this.shown) * this.pxPerBeat;
      const mesh = b.mesh;
      // The quad is larger than the bar by the halo on every side.
      mesh.scale.set(barW + 2 * HALO, barH + 2 * HALO, 1);
      mesh.position.set(x + w / 2, yBottom + barH / 2, b.index === this.currentIndex ? 1 : 0);
      const mat = mesh.material as THREE.ShaderMaterial;
      (mat.uniforms.uSize.value as THREE.Vector2).set(barW, barH);
      const isNow = b.index === this.currentIndex;
      const gone = b.index < this.currentIndex;
      mat.uniforms.uBright.value = isNow ? 1.35 : 1;
      // Bars already played fade as they sink below the key edge.
      mat.uniforms.uAlpha.value = gone ? Math.max(0, 1 + yBottom / 60) * 0.5 : 1;
    }
  }

  private burst(midi: number, color: number, count: number, energy: number): void {
    const span = this.keyX(midi);
    if (!span || this.reduced) return;
    const cx = (span.x + span.w / 2) * this.width;
    const c = new THREE.Color(color);
    for (let i = 0; i < count; i++) {
      const k = this.pCursor++ % this.P_COUNT;
      this.pPos[k * 3] = cx + (Math.random() - 0.5) * span.w * this.width * 0.6;
      this.pPos[k * 3 + 1] = 2 + Math.random() * 6;
      this.pPos[k * 3 + 2] = 2;
      const a = (Math.random() - 0.5) * 1.6;
      const v = (60 + Math.random() * 160) * energy;
      this.pVel[k * 3] = Math.sin(a) * v;
      this.pVel[k * 3 + 1] = Math.cos(a) * v + 40;
      this.pVel[k * 3 + 2] = 0;
      this.pLife[k] = 0.8 + Math.random() * 0.5;
      this.pColor[k * 3] = c.r;
      this.pColor[k * 3 + 1] = c.g;
      this.pColor[k * 3 + 2] = c.b;
    }
    const g = this.particles.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.life.needsUpdate = true;
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.lastT = performance.now();
    this.tick();
  }

  private tick = () => {
    if (!this.running || !this.renderer) return;
    this.raf = requestAnimationFrame(this.tick);
    const t0 = performance.now();
    const dt = Math.min(0.05, (t0 - this.lastT) / 1000);
    this.lastT = t0;

    // Ease the river to the current step. Fast enough to feel like the note
    // fell, slow enough to be read as motion.
    const gap = this.target - this.shown;
    if (Math.abs(gap) > 1e-3) {
      this.shown += gap * (this.reduced ? 1 : Math.min(1, dt * 9));
      this.layout();
    }

    // Particles.
    let anyAlive = false;
    for (let k = 0; k < this.P_COUNT; k++) {
      if (this.pLife[k] <= 0) continue;
      anyAlive = true;
      this.pLife[k] -= dt * 1.4;
      this.pVel[k * 3 + 1] -= 220 * dt; // gravity: sparks rise, then fall
      this.pVel[k * 3] *= 0.985;
      this.pPos[k * 3] += this.pVel[k * 3] * dt;
      this.pPos[k * 3 + 1] += this.pVel[k * 3 + 1] * dt;
    }
    if (anyAlive) {
      const g = this.particles.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.life.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);
    this.frameMs = this.frameMs * 0.9 + (performance.now() - t0) * 0.1;
  };
}
