/**
 * The painted room behind everything.
 *
 * Three paintings in depth — sky, street, foreground — each with a day and a
 * night version, cross-faded by the theme. A little parallax follows the
 * pointer so the street has depth, and nothing else moves: the paintings do
 * the work, code only hangs them. All ten paintings live in public/scenes/
 * and are described in PROMPTS.md there.
 */

export interface SceneHandle {
  setTheme(theme: "light" | "night"): void;
  dispose(): void;
}

const LAYERS = [
  { name: "sky", depth: 0.4 },
  { name: "street", depth: 1.0 },
  { name: "fore", depth: 2.2 },
] as const;

export function mountScene(root: HTMLElement): SceneHandle {
  root.replaceChildren();
  const nodes: Array<{ el: HTMLElement; depth: number }> = [];

  for (const layer of LAYERS) {
    const el = document.createElement("div");
    el.className = `scene-layer scene-${layer.name}`;
    // Both variants are stacked and cross-faded, so a theme switch never
    // flashes an unpainted frame while the other image decodes.
    for (const variant of ["day", "night"] as const) {
      const img = document.createElement("div");
      img.className = `scene-img is-${variant}`;
      img.style.backgroundImage = `url(/scenes/${layer.name}-${variant}.png)`;
      el.appendChild(img);
    }
    root.appendChild(el);
    nodes.push({ el, depth: layer.depth });
  }

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let targetX = 0;
  let targetY = 0;
  let x = 0;
  let y = 0;
  let raf = 0;

  const onMove = (e: PointerEvent) => {
    targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    targetY = (e.clientY / window.innerHeight - 0.5) * 2;
  };

  const tick = () => {
    raf = requestAnimationFrame(tick);
    // Ease toward the pointer so the room sways rather than snaps.
    x += (targetX - x) * 0.04;
    y += (targetY - y) * 0.04;
    if (Math.abs(targetX - x) < 1e-4 && Math.abs(targetY - y) < 1e-4) return;
    for (const n of nodes) {
      const dx = -x * 6 * n.depth;
      const dy = -y * 3 * n.depth;
      n.el.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
    }
  };

  if (!reduced) {
    window.addEventListener("pointermove", onMove, { passive: true });
    tick();
  }

  return {
    setTheme(theme) {
      root.dataset.theme = theme;
    },
    dispose() {
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      root.replaceChildren();
    },
  };
}
