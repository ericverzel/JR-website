// Point-cloud targets. Each returns a Float32Array of N xyz triples in world units
// (the camera sees roughly 8.3 units of height at z = 0).

const TAU = Math.PI * 2;

// Small seeded PRNG so every visit renders the same shapes.
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const gauss = (r) => {
  const u = 1 - r(), v = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
};

/* ---------- sampling a 2D drawing (or a photo) ---------- */

// Draws into an offscreen canvas, then scatters points with density = brightness.
// `draw(ctx, size)` can paint shapes, or drawImage() a portrait of JR.
export function fromDrawing(N, draw, { size = 7.2, depth = 0.9, seed = 3 } = {}) {
  const S = 400;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  draw(ctx, S);
  const { data } = ctx.getImageData(0, 0, S, S);

  const inside = [];
  for (let i = 0; i < S * S; i++) if (data[i * 4 + 3] > 8) inside.push(i);

  const r = rng(seed);
  const out = new Float32Array(N * 3);
  let n = 0;
  let guard = 0;
  while (n < N && guard++ < N * 60) {
    const idx = inside[(r() * inside.length) | 0];
    const lum = (data[idx * 4] / 255) * (data[idx * 4 + 3] / 255);
    if (r() > lum) continue;
    const x = (idx % S) + r();
    const y = ((idx / S) | 0) + r();
    out[n * 3] = (x / S - 0.5) * size;
    out[n * 3 + 1] = -(y / S - 0.5) * size;
    out[n * 3 + 2] = (r() - 0.5) * depth * lum;
    n++;
  }
  return out;
}

// Placeholder hero: a seated, meditating figure with a bright core at the chest.
// Swap for JR's portrait later: fromDrawing(N, (ctx, S) => ctx.drawImage(img, 0, 0, S, S)).
export function figure(N) {
  return fromDrawing(N, (ctx, S) => {
    const k = S / 512;
    ctx.scale(k, k);
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    const ell = (x, y, rx, ry) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill(); };

    ell(256, 430, 196, 50);            // crossed legs
    ell(98, 420, 62, 38);              // knees
    ell(414, 420, 62, 38);
    ctx.beginPath();                   // torso
    ctx.moveTo(186, 412);
    ctx.bezierCurveTo(166, 330, 152, 262, 188, 224);
    ctx.lineTo(324, 224);
    ctx.bezierCurveTo(360, 262, 346, 330, 326, 412);
    ctx.closePath(); ctx.fill();
    ell(256, 232, 94, 30);             // shoulders
    ctx.lineWidth = 34; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(172, 240); ctx.quadraticCurveTo(132, 320, 124, 400); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(340, 240); ctx.quadraticCurveTo(380, 320, 388, 400); ctx.stroke();
    ell(128, 404, 22, 16); ell(384, 404, 22, 16); // hands on knees
    ctx.fillRect(238, 176, 36, 56);    // neck
    ell(256, 140, 44, 54);             // head

    // Light falls off toward the edges; the heart glows.
    ctx.globalCompositeOperation = 'source-atop';
    const g = ctx.createRadialGradient(256, 290, 0, 256, 290, 280);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(110,110,110,1)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 512);
  }, { size: 7.4, depth: 1.2, seed: 11 });
}

export function sphere(N, R = 2.3, seed = 5) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const rad = Math.sqrt(1 - y * y);
    const th = ga * i;
    const shell = R * (1 + gauss(r) * 0.018) * (r() < 0.08 ? Math.cbrt(r()) : 1);
    out[i * 3] = Math.cos(th) * rad * shell;
    out[i * 3 + 1] = y * shell;
    out[i * 3 + 2] = Math.sin(th) * rad * shell;
  }
  return out;
}

// An eye. Like the DNA this returns parameters, not positions: (u, v, kind).
// kind 0 = upper lid edge, 1 = lower lid edge (u = -1..1 across, v = thickness jitter),
// 2 = iris (u = angle, v = 0..1 radius; fibres on radial spokes), 3 = pupil, 4 = lashes
// (u = where on the upper lid, v = 0..1 along the lash). The shader opens and closes it
// (see eyeShape() in particles.js).
export function eye(N, seed = 4) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const lashes = 30;
  for (let i = 0; i < N; i++) {
    const k = r();
    let u, v, kind;
    if (k < 0.2) { u = r() * 2 - 1; v = gauss(r); kind = 0; }
    else if (k < 0.34) { u = r() * 2 - 1; v = gauss(r); kind = 1; }
    else if (k < 0.74) { u = ((Math.floor(r() * 96) + gauss(r) * 0.12) / 96) * TAU; v = Math.pow(r(), 0.8); kind = 2; }
    else if (k < 0.86) { u = r() * TAU; v = Math.sqrt(r()); kind = 3; }
    else { const j = Math.floor(r() * lashes); u = -0.86 + (j + 0.5) / lashes * 1.72 + gauss(r) * 0.004; v = r(); kind = 4; }
    out[i * 3] = u; out[i * 3 + 1] = v; out[i * 3 + 2] = kind;
  }
  return out;
}

// DNA. Unlike the other shapes this returns parameters, not positions:
// (t along the axis -1..1, s, kind). kind 0/1 = the two backbones (s = tube jitter),
// kind 2 = a base-pair bar (s = 0..1 from one backbone to the other).
// The shader builds the helix from them each frame (see dna() in particles.js).
export function ribbon(N, seed = 6) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const pairs = 24;                       // ≈ ten per turn, like real DNA
  for (let i = 0; i < N; i++) {
    const k = r();
    if (k < 0.62) {
      out[i * 3] = r() * 2 - 1;
      out[i * 3 + 1] = gauss(r);
      out[i * 3 + 2] = k < 0.31 ? 0 : 1;
    } else {
      const j = (r() * pairs) | 0;
      let sAlong = 0.08 + r() * 0.84;
      if (Math.abs(sAlong - 0.5) < 0.035) sAlong += sAlong < 0.5 ? -0.05 : 0.05; // where the pair meets
      out[i * 3] = -1 + (j + 0.5) * (2 / pairs) + gauss(r) * 0.0035;
      out[i * 3 + 1] = sAlong;
      out[i * 3 + 2] = 2;
    }
  }
  return out;
}

// A tilted disc of dust, like a galaxy seen from the side.
export function disc(N, seed = 7) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const tilt = 0.32;
  for (let i = 0; i < N; i++) {
    const rad = Math.pow(r(), 0.7) * 4.2;
    const a = r() * TAU;
    const x = Math.cos(a) * rad;
    const z = Math.sin(a) * rad;
    const y = gauss(r) * 0.12 * (1.2 - rad / 4.2);
    out[i * 3] = x;
    out[i * 3 + 1] = y * Math.cos(tilt) - z * Math.sin(tilt);
    out[i * 3 + 2] = y * Math.sin(tilt) + z * Math.cos(tilt);
  }
  return out;
}

// A thumbprint with a real loop pattern (the most common fingerprint type):
//  - hairpin ridges wrap a slanted "core line" that runs from the core out to the bottom-left,
//    so ridges enter from the left, turn around the core and leave on the same side;
//  - the same field rounds into broad arches across the top;
//  - near-horizontal ridges fill the bottom, meeting the loop at a delta on the lower right.
// Ridges are spaced ~4–5 glyph cells apart (bold, icon-like) so each one reads as a line of characters.
// Returns 0..1 ridge strength at normalised coords (x right, y up, print ≈ ±0.72 × ±1).
const FP = { spacing: 0.118, core: [0.06, 0.2], tail: [-1.1, -1.5] };
export function fingerprintField(x, y) {
  const ax = 0.72 - Math.max(0, y) * 0.1;              // thumb outline: narrower toward the tip
  const edge = (x / ax) ** 2 + (y / 1) ** 2;
  if (edge >= 1) return 0;

  // Distance to the core line → hairpin loops opening to the bottom-left.
  const [cx, cy] = FP.core, [tx, ty] = FP.tail;
  const vx = tx - cx, vy = ty - cy;
  const t = Math.max(0, Math.min(1, ((x - cx) * vx + (y - cy) * vy) / (vx * vx + vy * vy)));
  const px = x - (cx + vx * t), py = y - (cy + vy * t);
  const dLoop = Math.hypot(px * 0.92, py * 1.08);       // slightly wider than tall above the core

  // Lower ridges run roughly horizontal below the delta line, sagging a little in the middle.
  // Above that line this field rises fast, so the loop owns the upper print.
  const yL = -0.36 + 0.06 * Math.cos(x * 2.4), D0 = 0.27;
  const dBase = y < yL ? D0 + (yL - y) : D0 + (y - yL) * 2.5;

  // Whichever field is nearer wins; their seam forms the delta.
  const k = 0.06;                                        // soft-min keeps the junction smooth
  const h = Math.max(0, Math.min(1, 0.5 + 0.5 * (dBase - dLoop) / k));
  let f = dBase * (1 - h) + dLoop * h - k * h * (1 - h);

  // Organic warp so ridges aren't perfect offsets of each other.
  f += 0.016 * Math.sin(x * 7 + y * 3) + 0.012 * Math.sin(y * 9 - x * 5);

  const phase = (f / FP.spacing) * Math.PI * 2;
  let v = 0.5 + 0.5 * Math.cos(phase);
  v = v > 0.64 ? Math.min(1, (v - 0.64) / 0.16) : 0;     // bold ridge ≈ 30% of each period, wide valleys

  // Minutiae: a few ridge endings and bifurcation gaps.
  const m = Math.sin(x * 31 + y * 7) * Math.sin(x * 11 - y * 37) * Math.sin(y * 19 + 3);
  if (m > 0.9) v *= 0.1;

  // Soft rim and the faint papillary lines fading at the very edge.
  v *= 1 - Math.max(0, Math.min(1, (edge - 0.86) / 0.14));
  return v;
}

export function fingerprint(N) {
  return fromDrawing(N, (ctx, S) => {
    const img = ctx.createImageData(S, S);
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        const v = fingerprintField((px / S - 0.5) * 2, -(py / S - 0.5) * 2);
        if (v <= 0) continue;
        const i = (py * S + px) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
        img.data[i + 3] = Math.round(v * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, { size: 7.8, depth: 0.2, seed: 8 });
}

// A thin plasma ring with a faint halo.
export function ring(N, R = 2.7, seed = 9) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = r() * TAU;
    const halo = r() < 0.18;
    const spread = halo ? 0.35 : 0.05;
    const rad = R + gauss(r) * spread;
    out[i * 3] = Math.cos(a) * rad;
    out[i * 3 + 1] = Math.sin(a) * rad;
    out[i * 3 + 2] = gauss(r) * spread;
  }
  return out;
}

// Rolling field of lines, seen from slightly above.
export function wave(N, seed = 10) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const lines = 46;
  const tilt = 0.5;
  for (let i = 0; i < N; i++) {
    const x = (r() - 0.5) * 15;
    const z = (((r() * lines) | 0) / (lines - 1) - 0.5) * 7;
    const y = Math.sin(x * 0.55 + z * 0.9) * 0.45 + Math.cos(z * 1.4 - x * 0.25) * 0.25;
    out[i * 3] = x;
    out[i * 3 + 1] = y * Math.cos(tilt) - z * Math.sin(tilt) - 0.6;
    out[i * 3 + 2] = y * Math.sin(tilt) + z * Math.cos(tilt);
  }
  return out;
}

// A book that opens. Like the DNA this returns parameters, not positions:
// (s across the sheet 0..1 from the spine, t down the sheet 0..1, part), where part is
// 0 = back cover + page block (right), 1 = front cover (swings left),
// 2..2+PAGES-1 = single pages that turn; the fraction of part is depth in the block.
// The shader builds and animates it (see bookShape() in particles.js).
export const BOOK_PAGES = 7;
export function book(N, seed = 12) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const edge = () => (r() < 0.5 ? 0.004 : 0.996);
  for (let i = 0; i < N; i++) {
    const k = r();
    let s, t, part;
    if (k < 0.34) {                           // back block: back cover face + page edges
      const kind = r();
      if (kind < 0.55) { s = r(); t = r(); }
      else if (kind < 0.8) { s = 0.996; t = r(); }   // fore-edge (stacked page edges)
      else { s = r(); t = edge(); }                  // head and tail edges
      part = r() * 0.999;
    } else if (k < 0.58) {                    // front cover, with a drawn border and a strong outline
      const kind = r();
      if (kind < 0.55) { s = r(); t = r(); }
      else if (kind < 0.85) { s = r() < 0.5 ? edge() : r(); t = s === 0.004 || s === 0.996 ? r() : edge(); }
      else { const m = 0.1; s = m + r() * (1 - 2 * m); t = r() < 0.5 ? m : 1 - m; } // inset border line
      part = 1 + r() * 0.3;
    } else {                                  // pages that turn
      const p = (r() * BOOK_PAGES) | 0;
      s = r() < 0.25 ? edge() : r(); t = r() < 0.15 ? edge() : r();
      part = 2 + p + r() * 0.2;
    }
    out[i * 3] = s; out[i * 3 + 1] = t; out[i * 3 + 2] = part;
  }
  return out;
}

// A spiral galaxy, flat in the x–z plane (y is its thickness); the shader tilts it
// and spins it with differential rotation (inner stars faster than outer ones).
export function spiral(N, seed = 13) {
  const r = rng(seed);
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const k = r();
    let x, y, z;
    if (k < 0.2) {                         // bulge: a bright, dense core
      x = gauss(r) * 0.42; z = gauss(r) * 0.42; y = gauss(r) * 0.26;
    } else if (k < 0.78) {                 // two logarithmic spiral arms
      const rad = 0.35 + Math.pow(r(), 0.75) * 4.3;
      const arm = (r() < 0.5 ? 0 : Math.PI);
      const a = arm + Math.log(rad / 0.35) * 2.15 + gauss(r) * (0.16 + rad * 0.035);
      const spread = gauss(r) * 0.12 * (1 + rad * 0.12);
      x = Math.cos(a) * rad + spread; z = Math.sin(a) * rad + spread;
      y = gauss(r) * 0.06 * (1.3 - rad / 5);
    } else {                               // soft disc of field stars
      const rad = Math.min(4.8, -Math.log(1 - r() * 0.98) * 1.25);
      const a = r() * Math.PI * 2;
      x = Math.cos(a) * rad; z = Math.sin(a) * rad; y = gauss(r) * 0.08;
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
  return out;
}

/* ---------- portrait ---------- */

// Turns a cut-out portrait (transparent background) into points. Density follows a
// tone map built for a character grid: contrast stretched across the face, local
// detail sharpened (curls, eyes, beard), a faint floor so dark hair still shows,
// shoulders faded out, and a gentle face-shaped bulge in z so it turns in 3D.
export function portrait(N, img, { height = 7.6, seed = 21 } = {}) {
  const W = 300;
  const H = Math.round((W * img.naturalHeight) / img.naturalWidth);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;

  const lum = new Float32Array(W * H);
  const mask = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    mask[i] = d[i * 4 + 3] / 255;
    lum[i] = (0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) / 255;
  }

  // Stretch contrast between the 3rd and 99th percentile of the person.
  const vals = [];
  for (let i = 0; i < W * H; i++) if (mask[i] > 0.5) vals.push(lum[i]);
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * 0.03)];
  const hi = vals[Math.floor(vals.length * 0.99)];

  // Box blur (two passes) for an unsharp mask.
  const blur = (src, r) => {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < W) { s += src[y * W + xx]; n++; } }
      tmp[y * W + x] = s / n;
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < H) { s += tmp[yy * W + x]; n++; } }
      out[y * W + x] = s / n;
    }
    return out;
  };
  const soft = blur(lum, 4);

  const tone = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (mask[i] < 0.05) continue;
    let t = Math.min(1, Math.max(0, (lum[i] - lo) / (hi - lo)));
    t += (lum[i] - soft[i]) * 2.4;             // local detail (curls, eyes, smile lines)
    t = smoothstep(0.12, 0.92, t);              // S-curve: deeper shadows, brighter skin
    t = Math.pow(t, 1.25);
    t = Math.max(0.07, t);                      // faint floor so dark hair keeps its outline
    const fy = y / H;
    t *= 1 - smoothstep(0.74, 0.98, fy) * 0.9;  // let the shoulders fall away
    tone[i] = t * mask[i];
  }

  const r = rng(seed);
  const out = new Float32Array(N * 3);
  const aspect = W / H;
  // Sculpted depth so the face turns like a head, not a card. Landmarks are measured on
  // JR's cut-out (u across, v down, 0..1): eyes ≈ (.37/.57, .465), nose tip ≈ (.47, .61),
  // mouth ≈ (.485, .715), chin ≈ (.485, .89). Units: world units at scale 1.
  const g2 = (u, v, cu, cv, su, sv) => Math.exp(-(((u - cu) / su) ** 2 + ((v - cv) / sv) ** 2));
  const depthAt = (u, v) => {
    // Egg-shaped head, deepest at the centre of the face.
    const e = ((u - 0.49) / 0.30) ** 2 + ((v - 0.47) / 0.46) ** 2;
    let z = 2.3 * Math.sqrt(Math.max(0, 1 - e));
    // Neck and shoulders sit back behind the jaw.
    if (v > 0.82) z = Math.max(z, 0.9 - (v - 0.82) * 4) * (1 - smoothstep(0.86, 1.0, v) * 0.6);
    // Features (scaled so the nose stands out about a quarter of the face's width).
    let f = 0;
    f += 1.2 * Math.exp(-(((u - 0.47) / 0.038) ** 2)) * smoothstep(0.43, 0.6, v) * (1 - smoothstep(0.61, 0.665, v)); // nose ridge
    f += 0.5 * g2(u, v, 0.47, 0.6, 0.075, 0.035);       // nose wings
    f += 0.4 * Math.exp(-(((v - 0.415) / 0.026) ** 2)) * Math.exp(-(((u - 0.47) / 0.17) ** 2)); // brow ridge
    f -= 0.6 * g2(u, v, 0.366, 0.465, 0.055, 0.036);    // eye sockets
    f -= 0.6 * g2(u, v, 0.573, 0.465, 0.055, 0.036);
    f += 0.35 * g2(u, v, 0.34, 0.565, 0.06, 0.05);      // cheekbones
    f += 0.35 * g2(u, v, 0.61, 0.565, 0.06, 0.05);
    f += 0.35 * g2(u, v, 0.485, 0.715, 0.07, 0.025);    // lips
    f += 0.3 * g2(u, v, 0.485, 0.86, 0.065, 0.045);     // chin
    f -= 0.2 * g2(u, v, 0.485, 0.66, 0.05, 0.015);      // under the nose
    const faceMask = Math.sqrt(Math.max(0, 1 - (((u - 0.48) / 0.24) ** 2 + ((v - 0.6) / 0.3) ** 2)));
    return z + f * Math.min(1, faceMask * 2.5) - 1.4;   // (kept for reference; the portrait uses depthSoft below)
  };

  let n = 0, guard = 0;
  while (n < N && guard++ < N * 80) {
    const x = r() * W, y = r() * H;
    const i = (y | 0) * W + (x | 0);
    if (r() > tone[i]) continue;
    const u = x / W, v = y / H;
    out[n * 3] = (u - 0.5) * height * aspect;
    out[n * 3 + 1] = -(v - 0.5) * height;
    // The original gentle bulge (crisp front view) plus a faint hint of nose and brow,
    // so the turn has some relief without smearing the face head-on.
    const e = ((u - 0.5) / 0.3) ** 2 + ((v - 0.5) / 0.46) ** 2;
    const hint = 0.35 * Math.exp(-(((u - 0.47) / 0.04) ** 2)) * smoothstep(0.44, 0.6, v) * (1 - smoothstep(0.61, 0.66, v))
               + 0.12 * Math.exp(-(((v - 0.415) / 0.03) ** 2)) * Math.exp(-(((u - 0.47) / 0.17) ** 2));
    out[n * 3 + 2] = Math.sqrt(Math.max(0, 1 - e)) * 0.9 + hint + (r() - 0.5) * 0.06;
    n++;
  }
  return out;
}

function smoothstep(a, b, t) { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); }
