// Glyph atlas for the character grid: Persian letters and Old Persian cuneiform
// (the script of the Achaemenid inscriptions), in an 8 × 8 texture.
// Glyphs are drawn at the exact device-pixel size of a grid cell (no scaling, so
// they stay sharp) and ordered from least to most ink, so brightness can pick them.

export const PERSIAN = [...'ابپتثجچحخدذرزژسشصضطظعغفقکگلمنوهی'];
export const CUNEIFORM = Array.from({ length: 32 }, (_, i) => String.fromCodePoint(0x103a0 + i));
export const GLYPHS = [...PERSIAN, ...CUNEIFORM]; // 64 = 8 × 8
export const GRID = 8;

const FONTS = {
  persian: '"Noto Naskh Arabic", "Geeza Pro", serif',
  cuneiform: '"Noto Sans Old Persian", sans-serif',
};
const fontFor = (g, px) => (PERSIAN.includes(g) ? `500 ${px}px ${FONTS.persian}` : `${px}px ${FONTS.cuneiform}`);

// Fetch only the 64 glyphs we draw from Google Fonts (a few KB).
function loadFonts() {
  const text = encodeURIComponent(GLYPHS.join(''));
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?family=Noto+Naskh+Arabic:wght@500&family=Noto+Sans+Old+Persian&text=${text}&display=block`;
  document.head.appendChild(link);
  const loaded = new Promise((resolve) => { link.onload = resolve; link.onerror = resolve; });
  return loaded.then(() => Promise.all([
    document.fonts.load(fontFor(PERSIAN[0], 48), PERSIAN.join('')),
    document.fonts.load(fontFor(CUNEIFORM[0], 48), CUNEIFORM.join('')),
  ])).catch(() => {});
}

// Measure each glyph's ink so the atlas runs light → dense.
function inkOrder() {
  const S = 48;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  const ink = GLYPHS.map((g) => {
    ctx.clearRect(0, 0, S, S);
    ctx.font = fontFor(g, S * 0.8);
    ctx.fillText(g, S / 2, S / 2);
    const d = ctx.getImageData(0, 0, S, S).data;
    let sum = 0;
    for (let i = 3; i < d.length; i += 4) sum += d[i];
    return { g, sum };
  });
  return ink.sort((a, b) => a.sum - b.sum).map((x) => x.g);
}

export function glyphAtlas(onUpdate) {
  const canvas = document.createElement('canvas');
  let cell = 24;
  let order = GLYPHS;

  const draw = () => {
    canvas.width = canvas.height = cell * GRID;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const px = Math.round(cell * 0.78);
    order.forEach((g, i) => {
      const x = (i % GRID) * cell + cell / 2;
      const y = Math.floor(i / GRID) * cell + cell / 2;
      ctx.font = fontFor(g, px);
      // Naskh letters sit high in their box; nudge them to the centre. Whole pixels keep edges crisp.
      ctx.fillText(g, Math.round(x), Math.round(PERSIAN.includes(g) ? y - cell * 0.06 : y));
    });
    onUpdate?.();
  };

  loadFonts().then(() => { order = inkOrder(); draw(); });
  draw(); // system fallback fonts first, so nothing waits

  return {
    canvas,
    // Redraw at a new cell size (device pixels), e.g. after a resize.
    setCell(px) { if (px !== cell) { cell = px; draw(); } },
  };
}
