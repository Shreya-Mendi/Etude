/**
 * Confetti for the moments that deserve it: a mastered phrase gets a small
 * burst, a finished piece gets the sky. Notes, stars and petals in the
 * app's own colours, drawn on one full-screen canvas that removes itself.
 */

const GLYPHS = ["♪", "♫", "✦", "✧", "❀", "✿", "♩"];
const COLORS = ["#e2b96a", "#ffd98a", "#9ad7ff", "#c98b8b", "#b7ffe3", "#f4ede0", "#a89bb0"];

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  glyph: string;
  color: string;
  life: number;
}

export function confetti(intensity: "burst" | "sky" = "burst", origin?: { x: number; y: number }): void {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const canvas = document.createElement("canvas");
  canvas.className = "confetti";
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d")!;

  const count = intensity === "sky" ? 220 : 60;
  const ox = origin?.x ?? canvas.width / 2;
  const oy = origin?.y ?? canvas.height * 0.45;
  const pieces: Piece[] = [];
  for (let i = 0; i < count; i++) {
    const a = intensity === "sky" ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
    const v = intensity === "sky" ? 2 + Math.random() * 9 : 5 + Math.random() * 9;
    pieces.push({
      x: intensity === "sky" ? Math.random() * canvas.width : ox,
      y: intensity === "sky" ? -20 - Math.random() * canvas.height * 0.5 : oy,
      vx: Math.cos(a) * v,
      vy: intensity === "sky" ? 1 + Math.random() * 2 : Math.sin(a) * v,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.2,
      size: 14 + Math.random() * 16,
      glyph: GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      life: 1,
    });
  }

  const started = performance.now();
  const duration = intensity === "sky" ? 5200 : 2200;
  const tick = () => {
    const t = performance.now() - started;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.vy += intensity === "sky" ? 0.02 : 0.28;
      p.vx *= 0.99;
      p.x += p.vx + Math.sin(t / 300 + p.rot) * 0.6;
      p.y += p.vy;
      p.rot += p.vr;
      p.life = Math.max(0, 1 - t / duration);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, p.life * 1.6);
      ctx.fillStyle = p.color;
      ctx.font = `${p.size}px "Cormorant Garamond", serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(p.glyph, 0, 0);
      ctx.restore();
    }
    if (t < duration) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}
