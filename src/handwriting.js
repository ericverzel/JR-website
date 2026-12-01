import { parse } from 'opentype.js';

// The hero question, written as if by pen. The script font's letters are read with opentype.js
// and each line becomes an SVG. To write them the way a hand would, every letter is drawn
// off-screen, thinned down to its one-pixel spine, and that spine is traced into pen strokes.
// The pen then follows those strokes: it starts at the left of each letter and always carries
// on from the stroke end nearest where it just was. A wide round line drawn along each stroke
// uncovers the real letter beneath it, so the shape is the font's, exactly, and the glowing nib
// rides the very line being written. Fresh ink is wet (a little brighter, a soft sheen and a
// hint of bleed) and dries back to the final matte line over a couple of seconds.

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
};

/* ---------- a letter's spine: rasterise, thin (Zhang–Suen), trace into polylines ---------- */
function skeletonStrokes(pathData, bbox, scale) {
  const pad = 4;
  const W = Math.ceil((bbox.x2 - bbox.x1) * scale) + pad * 2;
  const H = Math.ceil((bbox.y2 - bbox.y1) * scale) + pad * 2;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.setTransform(scale, 0, 0, scale, pad - bbox.x1 * scale, pad - bbox.y1 * scale);
  ctx.fill(new Path2D(pathData));
  const data = ctx.getImageData(0, 0, W, H).data;
  const img = new Uint8Array(W * H);
  let area = 0;
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] > 110) { img[i] = 1; area++; }

  // Zhang–Suen thinning
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : img[y * W + x]);
  let changed = true;
  const del = [];
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        if (!img[y * W + x]) continue;
        const p2 = at(x, y - 1), p3 = at(x + 1, y - 1), p4 = at(x + 1, y), p5 = at(x + 1, y + 1);
        const p6 = at(x, y + 1), p7 = at(x - 1, y + 1), p8 = at(x - 1, y), p9 = at(x - 1, y - 1);
        const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (b < 2 || b > 6) continue;
        const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
        let a = 0; for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) a++;
        if (a !== 1) continue;
        if (pass === 0 ? (p2 * p4 * p6 || p4 * p6 * p8) : (p2 * p4 * p8 || p2 * p6 * p8)) continue;
        del.push(y * W + x);
      }
      for (const i of del) img[i] = 0;
      if (del.length) changed = true;
    }
  }

  // trace: split at junctions, then walk each run of pixels
  const N8 = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];   // straight neighbours first
  const deg = (x, y) => { let n = 0; for (const [dx, dy] of N8) n += at(x + dx, y + dy); return n; };
  let skelLen = 0;
  const junction = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (img[y * W + x]) { skelLen++; if (deg(x, y) >= 3) junction[y * W + x] = 1; }
  const seen = new Uint8Array(W * H);
  const free = (x, y) => at(x, y) && !junction[y * W + x] && !seen[y * W + x];
  const freeDeg = (x, y) => { let n = 0; for (const [dx, dy] of N8) if (at(x + dx, y + dy) && !junction[(y + dy) * W + x + dx]) n++; return n; };
  const walk = (sx, sy) => {
    const pts = [];
    let x = sx, y = sy;
    for (;;) {
      seen[y * W + x] = 1; pts.push([x, y]);
      let moved = false;
      for (const [dx, dy] of N8) if (free(x + dx, y + dy)) { x += dx; y += dy; moved = true; break; }
      if (!moved) break;
    }
    // reach into a neighbouring junction at each end, so strokes meet
    const reach = (p) => { for (const [dx, dy] of N8) if (junction[(p[1] + dy) * W + p[0] + dx]) return [p[0] + dx, p[1] + dy]; return null; };
    const a = reach(pts[0]), b = reach(pts[pts.length - 1]);
    if (a) pts.unshift(a);
    if (b && pts.length > 1) pts.push(b);
    return pts;
  };
  const runs = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (free(x, y) && freeDeg(x, y) <= 1) runs.push(walk(x, y));   // open strokes from their ends
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (free(x, y)) runs.push(walk(x, y));                         // closed loops
  // back to font units, lightly smoothed
  const toUnits = ([x, y]) => [(x - pad) / scale + bbox.x1, (y - pad) / scale + bbox.y1];
  const strokes = runs.filter((r) => r.length >= 3).map((r) => {
    const sm = r.map((p, i) => {
      if (i === 0 || i === r.length - 1) return p;
      const a = r[i - 1], c = r[i + 1];
      return [(a[0] + p[0] * 2 + c[0]) / 4, (a[1] + p[1] * 2 + c[1]) / 4];
    });
    return sm.map(toUnits);
  });
  const thickness = skelLen ? area / skelLen / scale : 0;   // average pen width, in font units
  return { strokes, thickness };
}

// Order a letter's strokes like a hand would: start at its left, then always continue from the
// stroke end nearest the pen.
function penOrder(strokes) {
  const left = (s) => Math.min(s[0][0], s[s.length - 1][0]);
  const rest = strokes.slice().sort((a, b) => left(a) - left(b));
  const out = [];
  let pen = null;
  while (rest.length) {
    let bi = 0, flip = false, best = Infinity;
    rest.forEach((s, i) => {
      const a = s[0], b = s[s.length - 1];
      const da = pen ? Math.hypot(a[0] - pen[0], a[1] - pen[1]) : a[0];
      const db = pen ? Math.hypot(b[0] - pen[0], b[1] - pen[1]) : b[0];
      const d = Math.min(da, db) + (pen ? 0 : i * 1e-3);
      if (d < best) { best = d; bi = i; flip = db < da; }
    });
    const s = rest.splice(bi, 1)[0];
    if (flip) s.reverse();
    out.push(s);
    pen = s[s.length - 1];
  }
  return out;
}

let uid = 0;

export async function createPenWriting(lineEls, fontUrl) {
  const font = parse(await (await fetch(fontUrl)).arrayBuffer());
  const upm = font.unitsPerEm;
  const weight = upm * 0.012;      // a hair of extra weight, like the old text-stroke
  const scale = 240 / upm;         // raster size for finding each letter's spine

  const lines = lineEls.map((el) => {
    const text = el.textContent;
    const glyphPaths = font.getPaths(text, 0, 0, upm, { kerning: true });
    let x0 = Infinity, x1 = -Infinity;
    glyphPaths.forEach((p) => { const b = p.getBoundingBox(); if (b.x2 > b.x1) { x0 = Math.min(x0, b.x1); x1 = Math.max(x1, b.x2); } });
    const pad = upm * 0.06;
    x0 -= pad; x1 += pad;
    // A line box like the text it replaces: 1.1em tall, baseline 0.8em down. Swashes may overhang.
    const top = -upm * 0.82, height = upm * 1.1;
    const svg = svgEl('svg', { viewBox: `${x0.toFixed(1)} ${top} ${(x1 - x0).toFixed(1)} ${height}`, class: 'pen', 'aria-hidden': 'true' });
    svg.style.width = `${((x1 - x0) / upm).toFixed(3)}em`;
    svg.style.height = '1.1em';
    const defs = svgEl('defs');
    svg.append(defs);
    const blurId = `pen${uid++}`;
    const blur = svgEl('filter', { id: blurId, x: '-20%', y: '-20%', width: '140%', height: '140%' });
    blur.append(svgEl('feGaussianBlur', { stdDeviation: (upm * 0.007).toFixed(1) }));
    defs.append(blur);

    const strokes = [];
    let afterSpace = false;
    glyphPaths.forEach((gp) => {
      const d = gp.toPathData(1);
      if (!d) { afterSpace = true; return; }     // a space: the next letter starts a new word
      const bbox = gp.getBoundingBox();
      const { strokes: spine, thickness } = skeletonStrokes(d, bbox, scale);
      const inkW = Math.max(upm * 0.05, thickness * 2.4);       // wide enough to uncover the whole pen line
      const id = `pen${uid++}`;
      const mask = svgEl('mask', { id, maskUnits: 'userSpaceOnUse', x: x0 - upm, y: top - upm, width: x1 - x0 + 2 * upm, height: height + 2 * upm });
      defs.append(mask);
      // anything the spine misses (a dot, a hairline tip) is shown at the end of the letter
      const rest = svgEl('rect', { x: bbox.x1 - 20, y: bbox.y1 - 20, width: bbox.x2 - bbox.x1 + 40, height: bbox.y2 - bbox.y1 + 40, fill: '#fff' });
      rest.style.opacity = '0';
      mask.append(rest);
      const parts = penOrder(spine).map((pts) => {
        const pd = 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L');
        const path = svgEl('path', { d: pd, fill: 'none', stroke: '#fff', 'stroke-width': inkW.toFixed(1), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
        mask.append(path);
        return { path, len: 0 };
      });
      const glyph = svgEl('path', { d, fill: 'currentColor', stroke: 'currentColor', 'stroke-width': weight, mask: `url(#${id})` });
      // the wet sheen on top: a soft, slightly wider, lighter copy that fades as the ink dries
      const wet = svgEl('path', { d, fill: '#fff', stroke: '#fff', 'stroke-width': weight * 5, 'stroke-linejoin': 'round', mask: `url(#${id})`, filter: `url(#${blurId})` });
      wet.style.opacity = '0';
      svg.append(glyph, wet);
      if (!parts.length) parts.push({ path: null, len: 0 });
      parts.forEach((p, k) => strokes.push({ ...p, wet, rest, wordStart: afterSpace && k === 0, letterStart: k === 0, letterEnd: k === parts.length - 1 }));
      afterSpace = false;
    });

    el.textContent = '';
    el.append(svg);
    el.classList.add('is-pen');
    // Stroke lengths, measured once the SVG is in the page; hide every stroke until written.
    strokes.forEach((s) => {
      if (!s.path) return;
      s.len = s.path.getTotalLength();
      s.path.style.strokeDasharray = `${s.len} ${s.len}`;
      s.path.style.strokeDashoffset = String(s.len);
      s.path.style.visibility = 'hidden';   // a round cap on a not-yet-drawn stroke would show as a dot
    });
    return { el, svg, strokes, chars: text.length };
  });

  return {
    // Writes the lines one after another. onNib(x, y, visible) gives the nib's screen position.
    write(gsap, { onNib, gapBetweenLines = 0.1, charsPerSecond = 28, maxDuration = 3 } = {}) {
      const tl = gsap.timeline();
      const pos = new DOMPoint();
      lines.forEach((line, li) => {
        const total = line.strokes.reduce((a, s) => a + s.len, 0) || 1;
        const duration = line.chars / charsPerSecond;
        let at = li === 0 ? 0 : tl.duration() + gapBetweenLines;
        line.strokes.forEach((s) => {
          if (s.wordStart) at += 0.07;                          // between words the pen lifts and moves on
          else if (s.letterStart) at += 0.004;                   // the tiniest lift between letters
          const d = s.path ? Math.max(0.04, (s.len / total) * duration) : 0.05;
          if (s.letterStart) tl.set(s.wet, { opacity: 0.4 }, at);   // the ink goes down wet
          if (s.path) {
            const st = { p: 0 };
            tl.to(st, {
              p: 1, duration: d, ease: 'none',
              onStart: () => { s.path.style.visibility = 'visible'; },
              onUpdate: () => {
                s.path.style.strokeDashoffset = String(s.len * (1 - st.p));
                if (!onNib) return;
                const pt = s.path.getPointAtLength(st.p * s.len);
                const m = line.svg.getScreenCTM();
                if (!m) return;
                pos.x = pt.x; pos.y = pt.y;
                const q = pos.matrixTransform(m);
                onNib(q.x, q.y, true);
              },
            }, at);
          }
          at += d;
          if (s.letterEnd) {
            tl.to(s.rest, { opacity: 1, duration: 0.25, ease: 'power1.out' }, at);           // any last hairline
            tl.to(s.wet, { opacity: 0, duration: 0.6, ease: 'power2.out' }, at + 0.05);        // …and the ink dries
          }
        });
      });
      tl.add(() => onNib?.(0, 0, false));
      const full = tl.duration();
      if (full > maxDuration) tl.timeScale(full / maxDuration);   // the whole thing, ink drying included, never takes longer than maxDuration
      return tl;
    },
    // Show everything at once (reduced motion).
    showAll() {
      lines.forEach((l) => l.strokes.forEach((s) => {
        if (s.path) { s.path.style.strokeDashoffset = '0'; s.path.style.visibility = 'visible'; }
        s.rest.style.opacity = '1';
      }));
    },
  };
}
