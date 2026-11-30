import { PERSIAN, CUNEIFORM } from './glyphs.js';

// The loading screen: a quiet field of Persian letters and Old Persian cuneiform.
// As the page loads, a soft light opens from the centre and the signs inside it
// surface, slowly changing, like an inscription being read in the dark. When the
// page is ready the signs drift upward and fade, becoming the stars of the hero.

const GLYPHS = [...PERSIAN, ...CUNEIFORM];
const FONT = '"Noto Naskh Arabic", "Geeza Pro", "Noto Sans Old Persian", serif';
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
const smooth = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };

export function createLoader(canvas, { reduceMotion }) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let w = 0, h = 0, cell = 0, cols = 0, rows = 0, cells = [];
  let progress = 0, shown = 0, leaving = 0, leaveStart = 0, raf = 0, done = null;
  const start = performance.now();

  const resize = () => {
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = w <= 720 ? 15 : 18;
    cols = Math.ceil(w / cell) + 1; rows = Math.ceil(h / cell) + 1;
    cells = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      cells.push({ x: x * cell + cell / 2, y: y * cell + cell / 2, a: hash(i + 1), b: hash(i * 3.7 + 9), c: hash(i * 7.3 + 2) });
    }
  };
  resize();
  window.addEventListener('resize', resize);

  const frame = (now) => {
    const t = (now - start) / 1000;
    shown += (progress - shown) * 0.06;                           // the light opens smoothly, never in jumps
    const lv = leaving ? Math.min(1, (now - leaveStart) / 2600) : 0;
    const maxR = Math.hypot(w / 2, h / 2);
    const waveR = lv * maxR * 1.6;                                  // the wave's front, moving outward
    ctx.clearRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(cell * 0.62)}px ${FONT}`;
    const cx = w / 2, cy = h / 2;
    const reach = Math.hypot(cx, cy) * (0.12 + shown * 0.95);    // radius of the light
    for (const c of cells) {
      const d = Math.hypot(c.x - cx, (c.y - cy) * 1.15);
      // Inside the light, fading toward its edge; the centre stays a little quieter so the percentage reads.
      let a = smooth(reach, reach * 0.55, d) * (0.35 + 0.65 * smooth(40, 220, d));
      if (a < 0.01 && !leaving) continue;
      if (c.a > 0.42) a *= 0.15;   // the extra signs only show as the wave passes
      // Each sign breathes on its own slow rhythm; only some cells hold a sign at all.
      if (c.a > 0.42 && !leaving) continue;
      a *= 0.22 + 0.5 * (0.5 + 0.5 * Math.sin(t * (0.5 + c.b * 0.9) + c.c * 40));
      // Ready: a wave ripples out from the centre. As it passes, each sign flares and flickers
      // through new characters, then rises and fades, like stars settling into the night sky.
      let y = c.y, flare = 0, speed = 0.15 + c.b * 0.35;
      if (lv) {
        const front = waveR - d;
        flare = Math.max(0, 1 - Math.abs(front) / 90);
        const gone = smooth(0, 260 + c.c * 200, front);
        a = Math.max(a, flare * 0.9) * (1 - gone);
        y -= gone * (24 + c.c * 50);
        speed += flare * 14;
        if (a < 0.01) continue;
      }
      const idx = Math.floor(c.a * 997 + t * speed) % GLYPHS.length;  // swaps every few seconds; fast as the wave passes
      const ring = smooth(reach * 0.75, reach * 0.95, d) * (1 - lv); // the front of the light carries a little red
      ctx.fillStyle = (ring > 0.3 && c.c > 0.86) || (flare > 0.5 && c.c > 0.8) ? `rgba(214, 69, 58, ${a.toFixed(3)})` : `rgba(242, 237, 228, ${a.toFixed(3)})`;
      ctx.fillText(GLYPHS[idx], c.x, y);
    }
    if (lv >= 1) { done?.(); return; }
    raf = requestAnimationFrame(frame);
  };
  if (!reduceMotion) raf = requestAnimationFrame(frame);

  return {
    setProgress(p) { progress = Math.min(1, Math.max(0, p)); },
    // Resolves once the signs have drifted away.
    finish() {
      if (reduceMotion) return Promise.resolve();
      leaving = 1; leaveStart = performance.now();
      return new Promise((resolve) => { done = () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); resolve(); }; });
    },
  };
}
