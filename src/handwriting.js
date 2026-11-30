import { parse } from 'opentype.js';

// The hero question, written as if by pen. The script font's letter outlines are read with
// opentype.js and each line becomes an SVG. Every stroke of every letter is revealed by a
// mask that runs along its outline from its starting point in both directions at once, so
// the visible edge travels along the stroke the way ink follows a nib. Letters follow one
// another with a tiny lift, a little pause between words; a small glowing nib rides the
// stroke being drawn.

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS(NS, tag);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  return el;
};

// Split a path's commands into its separate contours (each M … Z).
function contours(path) {
  const out = [];
  let cur = '';
  for (const c of path.commands) {
    if (c.type === 'M' && cur) { out.push(cur); cur = ''; }
    if (c.type === 'M' || c.type === 'L') cur += `${c.type}${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    else if (c.type === 'Q') cur += `Q${c.x1.toFixed(1)} ${c.y1.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    else if (c.type === 'C') cur += `C${c.x1.toFixed(1)} ${c.y1.toFixed(1)} ${c.x2.toFixed(1)} ${c.y2.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
    else if (c.type === 'Z') cur += 'Z';
  }
  if (cur) out.push(cur);
  return out;
}

let uid = 0;

export async function createPenWriting(lineEls, fontUrl) {
  const font = parse(await (await fetch(fontUrl)).arrayBuffer());
  const upm = font.unitsPerEm;
  const ink = upm * 0.16;          // the revealing stroke: wide enough to cover the thickest pen line
  const weight = upm * 0.012;      // a hair of extra weight, like the old text-stroke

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

    // Letters in order; each letter's strokes in the font's order.
    const strokes = [];
    let afterSpace = false;
    glyphPaths.forEach((gp) => {
      const d = gp.toPathData(1);
      if (!d) { afterSpace = true; return; }     // a space: the next letter starts a new word
      const id = `pen${uid++}`;
      const mask = svgEl('mask', { id, maskUnits: 'userSpaceOnUse', x: x0 - upm, y: top - upm, width: x1 - x0 + 2 * upm, height: height + 2 * upm });
      defs.append(mask);
      const parts = contours(gp).map((cd) => {
        const fwd = svgEl('path', { d: cd, fill: 'none', stroke: '#fff', 'stroke-width': ink, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1 });
        const back = fwd.cloneNode();
        for (const s of [fwd, back]) { s.style.strokeDasharray = '1 1'; mask.append(s); }
        fwd.style.strokeDashoffset = '1';
        back.style.strokeDashoffset = '-1';
        return { fwd, back, len: 0, cd };
      });
      const glyph = svgEl('path', { d, fill: 'currentColor', stroke: 'currentColor', 'stroke-width': weight, mask: `url(#${id})` });
      svg.append(glyph);
      parts.forEach((p, k) => strokes.push({ ...p, wordStart: afterSpace && k === 0, letterStart: k === 0 }));
      afterSpace = false;
    });

    el.textContent = '';
    el.append(svg);
    el.classList.add('is-pen');
    // Outline lengths, measured once the SVG is in the page.
    const probe = svgEl('path');
    svg.append(probe);
    strokes.forEach((s) => { probe.setAttribute('d', s.cd); s.len = probe.getTotalLength(); });
    probe.remove();
    return { el, svg, strokes, chars: text.length };
  });

  const setStroke = (s, p) => {          // p: 0 → nothing, 0.5 → whole outline drawn
    s.fwd.style.strokeDashoffset = String(1 - p);
    s.back.style.strokeDashoffset = String(-(1 - p));
  };

  return {
    // Writes the lines one after another. onNib(x, y, visible) gives the nib's screen position.
    write(gsap, { onNib, gapBetweenLines = 0.28, charsPerSecond = 11 } = {}) {
      const tl = gsap.timeline();
      const pos = new DOMPoint();
      lines.forEach((line, li) => {
        const total = line.strokes.reduce((a, s) => a + s.len, 0);
        const duration = line.chars / charsPerSecond;          // same overall pace as before
        let at = li === 0 ? 0 : tl.duration() + gapBetweenLines;
        line.strokes.forEach((s) => {
          if (s.wordStart) at += 0.16;                          // between words the pen lifts and moves on
          else if (s.letterStart) at += 0.025;                  // the tiniest lift between letters
          const d = Math.max(0.05, (s.len / total) * duration);
          const st = { p: 0 };
          tl.to(st, {
            p: 0.5, duration: d, ease: 'sine.inOut',
            onUpdate: () => {
              setStroke(s, st.p);
              if (!onNib) return;
              const pt = s.fwd.getPointAtLength(st.p * s.len);
              const m = line.svg.getScreenCTM();
              if (!m) return;
              pos.x = pt.x; pos.y = pt.y;
              const q = pos.matrixTransform(m);
              onNib(q.x, q.y, true);
            },
          }, at);
          at += d;
        });
      });
      tl.add(() => onNib?.(0, 0, false));
      return tl;
    },
    // Show everything at once (reduced motion).
    showAll() { lines.forEach((l) => l.strokes.forEach((s) => setStroke(s, 0.5))); },
  };
}
