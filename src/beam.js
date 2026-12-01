import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { stageSize, onStageResize, touch } from './viewport.js';

// Hero, pure three.js (no images): a person on a grassy hilltop at night holds a
// flashlight up toward the Milky Way. Layered misty ridges, broadleaf and pine
// silhouettes framing both sides, grass in the wind, twinkling stars. The beam
// follows the pointer; the figure breathes and his arm and head follow the light.
// The camera never moves. It is level, with a lens shift, like a photograph.

const NOISE = /* glsl */ `
  float h31(vec3 p) { p = fract(p * 0.3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
    return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm3(vec3 p) { float v = 0., a = .5; for (int i = 0; i < 5; i++) { v += a * n3(p); p = p * 2.02 + 3.1; a *= .5; } return v; }
`;

// --- deterministic noise on the CPU ---
const fract = (x) => x - Math.floor(x);
const h2 = (x, z) => fract(Math.sin(x * 127.1 + z * 311.7) * 43758.5453);
const vnoise = (x, z) => {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz), b = h2(ix + 1, iz), c = h2(ix, iz + 1), d = h2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
};
const fbm1 = (x, seed, oct = 6) => { let v = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { v += a * vnoise(x * f, seed + i * 17); a *= 0.5; f *= 2.03; } return v; };
const rng = (s) => () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rand = rng(7);
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(6.2831853 * r());

// The hilltop: crest under the figure (z = 0), falling away steeply behind it and
// gently toward the camera, rounding off to both sides.
const heightAt = (x, z) => {
  const back = z < 0 ? 0.07 * z * z : 0.0042 * z * z;
  return -0.011 * x * x - back + (vnoise(x * 0.3 + 3, z * 0.3 + 9) - 0.5) * 0.18;
};

/* ---------------- silhouettes drawn in code (canvas), used as cut-out cards ---------------- */
// R channel = a little inner detail (leaf clumps catch a hint of sky), A = the shape.
function broadleafTexture(seed) {
  // An oak-like crown seen against the night: a solid dark mass with a fine, leafy edge.
  // Built from many small clumps (so the outline is ragged, not bubbly) over a solid core
  // (so nothing behind it shows through).
  const r = rng(seed);
  const W = 512, H = 640;
  const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
  const x = c.getContext('2d'); x.scale(2, 2);
  x.lineCap = 'round';
  const cx = W / 2, cy = H * 0.42, rx = W * (0.36 + r() * 0.06), ry = H * (0.3 + r() * 0.06);
  // trunk and main limbs
  x.strokeStyle = 'rgb(70,70,70)';
  const limb = (px, py, ang, len, w, d) => {
    const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
    x.lineWidth = w; x.beginPath(); x.moveTo(px, py);
    x.quadraticCurveTo((px + ex) / 2 + (r() - 0.5) * len * 0.3, (py + ey) / 2, ex, ey); x.stroke();
    if (d > 0) for (let i = 0; i < 2; i++) limb(ex, ey, ang + (i ? 1 : -1) * (0.35 + r() * 0.4), len * 0.7, w * 0.62, d - 1);
  };
  limb(cx + (r() - 0.5) * 16, H, -Math.PI / 2 + (r() - 0.5) * 0.1, H * 0.3, W * 0.055, 4);
  // the crown's outline: an irregular dome, flatter underneath
  const edge = (a) => 0.82 + 0.1 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 7 + seed * 2) + 0.04 * Math.sin(a * 13 + seed * 5);
  const inside = (px, py) => {
    const dx = (px - cx) / rx, dy = (py - cy) / (py > cy ? ry * 0.75 : ry);
    return Math.hypot(dx, dy) / edge(Math.atan2(dy, dx));
  };
  // solid core
  x.fillStyle = 'rgb(88,88,88)';
  x.beginPath();
  for (let i = 0; i <= 160; i++) {
    const a = (i / 160) * Math.PI * 2, k = edge(a) * 0.9;
    const px = cx + Math.cos(a) * rx * k, py = cy + Math.sin(a) * (Math.sin(a) > 0 ? ry * 0.75 : ry) * k;
    i ? x.lineTo(px, py) : x.moveTo(px, py);
  }
  x.fill();
  // many small leaf clumps, densest toward the edge, a few spilling just past it
  for (let i = 0; i < 900; i++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.35) * 1.04;
    const k = edge(a) * d;
    const lx = cx + Math.cos(a) * rx * k, ly = cy + Math.sin(a) * (Math.sin(a) > 0 ? ry * 0.75 : ry) * k;
    const R = 5 + r() * 9;
    const n = 14 + (R * 1.6 | 0);
    for (let j = 0; j < n; j++) {
      const b = r() * Math.PI * 2, rr = Math.sqrt(r()) * R;
      const px = lx + Math.cos(b) * rr, py = ly + Math.sin(b) * rr * 0.85;
      if (inside(px, py) > 1.08) continue;
      const v = Math.min(255, 105 + ((ly - py) / R) * 55 + r() * 80) | 0;   // tops of clumps catch a little sky
      x.fillStyle = `rgb(${v},${v},${v})`;
      x.beginPath(); x.arc(px, py, 0.7 + r() * 1.4, 0, Math.PI * 2); x.fill();
    }
  }
  return c;
}

function pineTexture(seed) {
  // A spruce against the night: a solid dark cone, its outline broken by drooping boughs
  // and hanging needles, so it reads as one dense silhouette with a ragged edge.
  const r = rng(seed);
  const W = 384, H = 768;
  const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2;
  const x = c.getContext('2d'); x.scale(2, 2);
  x.lineCap = 'round';
  const cx = W / 2 + (r() - 0.5) * 8;
  const phase = r() * 6;
  const widthAt = (t) => W * 0.48 * Math.pow(1 - t, 0.9) * (0.78 + 0.22 * Math.abs(Math.sin(t * 26 + phase + Math.sin(t * 7) * 0.8))) * Math.min(1, Math.max(0, (t - 0.02) / 0.06));
  // trunk
  x.strokeStyle = 'rgb(70,70,70)'; x.lineWidth = W * 0.03;
  x.beginPath(); x.moveTo(cx, H); x.lineTo(cx, H * 0.02); x.stroke();
  // solid core of the cone
  x.fillStyle = 'rgb(84,84,84)';
  x.beginPath();
  x.moveTo(cx, H * 0.02);
  for (let y = H * 0.02; y <= H * 0.95; y += 4) x.lineTo(cx + widthAt(1 - y / H) * (0.55 + r() * 0.1), y);
  for (let y = H * 0.95; y >= H * 0.02; y -= 4) x.lineTo(cx - widthAt(1 - y / H) * (0.55 + r() * 0.1), y);
  x.closePath(); x.fill();
  // boughs and needles on top, breaking up the edge
  for (let y = H * 0.97; y > H * 0.02; y -= 1.8) {
    const t = 1 - y / H;
    const w = widthAt(t);
    if (w <= 1) continue;
    for (const side of [-1, 1]) {
      const len = w * (0.6 + 0.4 * Math.pow(r(), 0.6));
      const droop = 0.15 + r() * 0.22;
      const ex = cx + side * len, ey = y + len * droop;
      const v = 95 + (r() * 100) | 0;
      x.strokeStyle = `rgb(${v},${v},${v})`;
      x.lineWidth = 2 + r() * 2.4;
      x.beginPath(); x.moveTo(cx, y); x.quadraticCurveTo(cx + side * len * 0.6, y - 2, ex, ey); x.stroke();
      const tufts = 3 + (len / 10 | 0);
      for (let k = 0; k < tufts; k++) {
        const f = 0.45 + r() * 0.55;
        const nx = cx + side * len * f, ny = y + (ey - y) * f * f;
        x.lineWidth = 1 + r() * 1.2;
        x.beginPath(); x.moveTo(nx, ny); x.lineTo(nx + side * (r() * 5), ny + 3 + r() * 8); x.stroke();
      }
    }
  }
  return c;
}

export function createBeam(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch { return null; }
  const stage = stageSize();
  const small = stage.w <= 720;
  const portrait = stage.w / stage.h < 0.8;
  const dpr = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camZ = 17;
  const camY = heightAt(0, camZ) + 0.4;                      // very low, in the grass, looking up at him
  const camera = new THREE.PerspectiveCamera(portrait ? 60 : 38, stage.w / stage.h, 0.1, 3000);
  camera.position.set(0, camY, camZ);
  camera.lookAt(0, camY, -100);                              // level, like a photo
  // He stands in the middle of the frame.
  const xP = 0;
  const feetY = heightAt(xP, 0);
  const FEET = portrait ? -0.42 : -0.5;            // where his feet sit on screen (NDC)
  const lift = FEET + 0.5;                          // ridges and trees below were laid out for feet at -0.5
  let shift = 0;
  const tanHalf = () => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const applyLens = () => {
    // Lens shift: keeps verticals straight and puts the figure low in the frame,
    // the sky above him.
    const feetNdc = (feetY - camY) / (camZ * tanHalf());
    shift = feetNdc - FEET;
    camera.updateProjectionMatrix();
    camera.projectionMatrix.elements[9] = shift;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  };
  applyLens();
  const yAtNdc = (ndcY, depth) => camY + (ndcY + shift) * depth * tanHalf();
  const xAtNdc = (ndcX, depth) => ndcX * depth * tanHalf() * camera.aspect;
  const ndcDir = (x, y) => new THREE.Vector3(x, y, 0.5).unproject(camera).sub(camera.position).normalize();

  const uTime = { value: 0 };
  const beamDir = new THREE.Vector3(0.45, 0.85, -0.25).normalize();
  const uBeamDir = { value: beamDir };

  /* ---------- Milky Way frame: a diagonal sweep from the upper left down to the lower right, like a
     long-exposure photo, crossing the beam rather than hiding behind it ---------- */
  const e1 = ndcDir(portrait ? -0.65 : -0.75, 1.15);
  const d2 = ndcDir(portrait ? 0.55 : 0.6, -0.45);
  const mwN = new THREE.Vector3().crossVectors(e1, d2).normalize();
  const e2 = new THREE.Vector3().crossVectors(mwN, e1).normalize();
  const phi = Math.atan2(d2.dot(e2), d2.dot(e1));

  // The sky turns slowly about the celestial pole, like a time-lapse.
  const pole = new THREE.Vector3(-0.35, 0.62, -0.7).normalize();
  const uRot = { value: new THREE.Matrix3() };
  const skyQ = new THREE.Quaternion(), skyQi = new THREE.Quaternion(), rotM4 = new THREE.Matrix4();

  /* ---------- sky: horizon haze to near-black overhead, the Milky Way's glow ---------- */
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1500, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { uTime, uBeamDir, uRot, uE1: { value: e1 }, uE2: { value: e2 }, uN: { value: mwN }, uPhi: { value: phi } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform vec3 uBeamDir, uE1, uE2, uN; uniform float uPhi; uniform mat3 uRot; varying vec3 vDir;
        ${NOISE}
        void main() {
          vec3 d = normalize(vDir);
          float el = d.y;
          // A real night sky is never one colour: deep blue overhead, a richer blue below it,
          // violet toward the horizon, and a faint magenta afterglow low on one side.
          vec3 zen = vec3(.004, .009, .045);
          vec3 mid = vec3(.009, .02, .085);
          vec3 hor = vec3(.05, .04, .13);
          float eh = smoothstep(-.03, .55, el);
          vec3 col = mix(hor, mid, smoothstep(0., .38, eh));
          col = mix(col, zen, smoothstep(.38, 1., eh));
          col += vec3(.0, .012, .06) * smoothstep(.15, -.9, d.x) * (1. - smoothstep(.0, .9, el) * .4);   // royal blue toward the left
          col += vec3(.07, .04, .018) * exp(-max(el, 0.) * 5.) * smoothstep(-.25, .85, d.x);          // warm brownish glow low on the right
          col += vec3(.03, .01, .03) * exp(-max(el, 0.) * 8.) * smoothstep(.25, -.85, d.x);           // a trace of magenta low on the left
          float cloud = smoothstep(.5, .78, fbm3(vec3(d.x * 5. + uTime * .015, d.y * 34., d.z * 5. - uTime * .008) + 3.)) * exp(-max(el - .02, 0.) * 26.) * smoothstep(-.01, .03, el);
          col = mix(col, vec3(.045, .055, .085), cloud * .8);              // low clouds on the far horizon
          vec3 m = uRot * d;                                            // the sky turns slowly
          // Milky Way, like a long-exposure photo: a wide band with a warm, dusty beige-pink core,
          // bright clumps of star clouds, dark dust lanes winding through it, and a soft violet-blue
          // glow spilling out to the sides. Brightest toward the upper right.
          float k = dot(m, uN);
          float th = atan(dot(m, uE2), dot(m, uE1));
          float str = (1. - smoothstep(uPhi * .85, uPhi * 1.15, th)) * smoothstep(-.6, -.1, th) * (.7 + .5 * smoothstep(0., uPhi, th));
          float kc = k - .018 * sin(th * 5. + 1.3);                     // the band meanders a little
          float w = .075 * (1. + .6 * (fbm3(m * 7.) - .5));
          float core = exp(-kc * kc / (w * w));
          float wide = exp(-kc * kc / (w * w * 5.));
          float cl = fbm3(m * 40.) * .35 + fbm3(m * 160.) * .65;        // fine grain of unresolved stars
          float clumps = smoothstep(.38, .72, fbm3(m * 13. + 2.));       // bright star clouds
          float rift = smoothstep(.47, .6, fbm3(m * 17. + 7.)) * exp(-pow(kc - w * .3 * sin(th * 7.), 2.) / (w * w * .3));
          float tint = smoothstep(.38, .62, fbm3(m * 5. + 11.));
          vec3 coreCol = mix(vec3(.5, .33, .17), vec3(.4, .19, .3), tint);       // warm tan ↔ dusky pink
          vec3 mw = coreCol * core * pow(cl, 2.1) * 1.25 * (.5 + clumps * 1.1) * (1. - rift * .93)
                  + vec3(.2, .22, .32) * core * clumps * clumps * pow(cl, 3.) * (1. - rift)   // bluish-white star clouds
                  + vec3(.06, .055, .14) * wide * cl * (1. - rift * .45);        // violet-blue glow around it
          col += mw * str;
          // the beam brightens the haze it passes through
          float ang = acos(clamp(dot(d, uBeamDir), -1., 1.));
          col += vec3(.015, .022, .04) * exp(-ang * ang / .02);
          gl_FragColor = vec4(col, 1.);
        }`,
    }),
  );
  sky.renderOrder = -2;
  scene.add(sky);

  /* ---------- stars: crisp points, thousands of faint ones, a few bright; dense dust in the Milky Way ---------- */
  let stars;
  {
    const nBg = small ? 50000 : 150000, nMw = small ? 22000 : 52000;
    const pos = [], size = [], bright = [], seed = [], col = [];
    const R = 1200;
    const push = (dir, s, b) => {
      pos.push(dir.x * R, dir.y * R, dir.z * R);
      size.push(s); bright.push(b); seed.push(rand());
      const warm = rand();
      const c = warm < 0.14 ? [1, 0.74, 0.52] : warm < 0.24 ? [1, 0.66, 0.86] : warm < 0.56 ? [0.62, 0.76, 1] : [0.93, 0.95, 1];
      col.push(...c);
    };
    const v = new THREE.Vector3();
    for (let i = 0; i < nBg; i++) {
      const az = (rand() - 0.5) * 2 * 1.15;                // ±66° around straight ahead
      const el = Math.asin(-0.03 + rand() * 0.95);
      v.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
      const m = Math.pow(rand(), 6);
      push(v, 1.35 + m * 1.0 + rand() * 0.45, 0.12 + m * 1.6 + Math.pow(rand(), 2) * 1.0);
    }
    const tmp = new THREE.Vector3();
    for (let i = 0; i < nMw; i++) {
      const th = -0.6 + rand() * (phi + 0.75);
      const strength = (1 - THREE.MathUtils.smoothstep(th, phi * 0.85, phi * 1.15)) * THREE.MathUtils.smoothstep(th, -0.6, -0.1);
      if (rand() > strength) continue;
      const off = gauss(rand) * 0.045;
      // clumps and dark lanes
      const clump = vnoise(th * 30, off * 300 + 5) * 0.6 + vnoise(th * 90, off * 900) * 0.4;
      if (rand() > clump * clump * 1.6) continue;
      tmp.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2, Math.sin(th)).addScaledVector(mwN, off).normalize();
      const m = Math.pow(rand(), 14);
      push(tmp, 0.8 + m * 1.5 + rand() * 0.25, 0.06 + Math.pow(rand(), 2) * 0.3 + m * 1.8);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('aBright', new THREE.Float32BufferAttribute(bright, 1));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
    stars = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uBeamDir, uDpr: { value: dpr } },
      vertexShader: /* glsl */ `
        attribute float aSize, aBright, aSeed; attribute vec3 aColor;
        uniform float uTime, uDpr; uniform vec3 uBeamDir;
        varying vec3 vC;
        void main() {
          vec3 d = normalize((modelMatrix * vec4(position, 0.)).xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
          float tw = .6 + .4 * sin(uTime * (1.2 + aSeed * 2.4) + aSeed * 80.) * sin(uTime * (.5 + aSeed) + aSeed * 13.);
          float ang = acos(clamp(dot(d, uBeamDir), -1., 1.));
          float reveal = 1. + 1.4 * exp(-ang * ang / .03);       // the light seems to find more stars
          vC = aColor * min(aBright * tw * reveal, 1.1) * smoothstep(-.02, .03, d.y);   // crisp points, no big glows
          gl_PointSize = aSize * uDpr;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main() {
          float r = length(gl_PointCoord - .5) * 2.;
          float a = exp(-r * r * 6.) - .003;
          if (a <= 0.) discard;
          gl_FragColor = vec4(vC * a, 1.);
        }`,
    }));
    stars.renderOrder = -1;
    stars.frustumCulled = false;
    scene.add(stars);
  }

  /* ---------- far ridges: layered, bluer and mistier with distance ---------- */
  const ridge = (depth, ndcTop, ndcAmp, freq, seed, color, mist, treeline = 0) => {
    const span = depth * tanHalf() * Math.max(camera.aspect, 1.2) * 3;
    const top = yAtNdc(ndcTop + lift, depth), amp = ndcAmp * depth * tanHalf();
    const unit = depth * tanHalf();
    const pts = [];
    const N = 700;
    for (let i = 0; i <= N; i++) {
      const x = -span / 2 + (i / N) * span;
      let y = top + (fbm1((x / unit) * freq, seed, 4) - 0.5) * amp * 3.2 + (fbm1((x / unit) * freq * 4, seed + 9, 3) - 0.5) * amp * 0.5;
      if (treeline) y += Math.pow(vnoise((x / unit) * 160, seed + 3), 2) * treeline * unit;
      pts.push(new THREE.Vector2(x, y));
    }
    const base = top - amp * 6 - 40;
    pts.push(new THREE.Vector2(span / 2, base), new THREE.Vector2(-span / 2, base));
    const geo = new THREE.ShapeGeometry(new THREE.Shape(pts));
    const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uCol: { value: new THREE.Color(color) }, uMist: { value: new THREE.Color(0x3a3430) }, uTop: { value: top + amp }, uAmp: { value: amp * 2.6 }, uMistAmt: { value: mist } },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: /* glsl */ `
        uniform vec3 uCol, uMist; uniform float uTop, uAmp, uMistAmt; varying vec3 vW;
        ${NOISE}
        void main() {
          float low = 1. - smoothstep(uTop - uAmp, uTop, vW.y);      // valley mist pools low
          float n = fbm3(vec3(vW.x * .02, vW.y * .05, 1.));
          vec3 c = mix(uCol, uMist, low * uMistAmt * (.7 + .5 * n));
          c *= .92 + .16 * fbm3(vec3(vW.xy * .08, 3.));              // forest texture on the slopes
          gl_FragColor = vec4(c, 1.);
        }`,
    }));
    m.position.z = camZ - depth;
    scene.add(m);
  };
  ridge(900, -0.37, 0.035, 0.9, 11, 0x1b2430, 0.3);
  ridge(620, -0.395, 0.035, 1.2, 23, 0x121922, 0.3);
  ridge(380, -0.42, 0.03, 1.6, 37, 0x0b1017, 0.25, 0.002);
  ridge(200, -0.445, 0.025, 2.1, 51, 0x06090d, 0.2, 0.003);
  {
    const d = 60, unit = d * tanHalf(), pts = [];
    for (let i = 0; i <= 200; i++) {
      const nx = -0.2 + i / 200 * 1.6, x = nx * unit * camera.aspect;
      const y = yAtNdc(FEET + 0.1 + 0.16 * Math.exp(-Math.pow((nx - 0.62) / 0.28, 2)) + (fbm1(nx * 9, 77, 4) - 0.5) * 0.03, d);
      pts.push(new THREE.Vector2(x, y));
    }
    pts.push(new THREE.Vector2(1.4 * unit * camera.aspect, yAtNdc(-1.4, d)), new THREE.Vector2(-0.2 * unit * camera.aspect, yAtNdc(-1.4, d)));
    const hill = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: 0x080b10 }));
    hill.position.z = camZ - d;
    scene.add(hill);
  }

  const uCloud = { value: 1 };   // cloud strength (1 = as designed)
  /* ---------- clouds: now and then a thin, barely-there bank drifts through the sky. Mostly the
     sky is clear; where a bank passes, wisps veil the stars a little and the beam lights them
     faintly as it crosses. ---------- */
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: { uTime, uBeamDir, uCloud },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uCloud; uniform vec3 uBeamDir; varying vec3 vDir;
        ${NOISE}
        void main() {
          vec3 d = normalize(vDir);
          float el = d.y;
          float band = smoothstep(.02, .12, el) * smoothstep(.8, .3, el);   // above the hills, below the zenith
          // a light, steady breeze carries them sideways; gentle gusts make the wisps stretch and
          // curl a little as they go
          float gust = sin(uTime * .05) * .5 + sin(uTime * .021 + 1.3) * .5;
          vec2 p = vec2(atan(d.x, -d.z) * 2.4 + uTime * .011 + gust * .04, el * 6. + sin(uTime * .03 + d.x * 3.) * .03);
          // where the banks are: a large, slow field, clear most of the time
          float bank = smoothstep(.5, .68, fbm3(vec3(p.x * .32, p.y * .45, uTime * .003)));   // clear most of the time
          // the wisps themselves, long and thin like high cirrus
          float warp = fbm3(vec3(p * 1.7, 3. + uTime * .004));
          float f = fbm3(vec3(p.x * 1.5 + warp * (.9 + gust * .15), p.y * 6. + warp * 1.4, uTime * .012));
          float wisp = smoothstep(.38, .68, f);
          float a = wisp * bank * band * uCloud;
          float ang = acos(clamp(dot(d, uBeamDir), -1., 1.));
          vec3 col = vec3(.03, .035, .062) + vec3(.06, .075, .12) * exp(-ang * ang / .03);   // the beam lights them faintly
          gl_FragColor = vec4(col, a * .45);
        }`,
    }),
  );
  clouds.renderOrder = -0.5;
  scene.add(clouds);

  /* ---------- the hill ---------- */
  const tg = new THREE.PlaneGeometry(320, 120, 260, 160);
  tg.translate(0, -20, 0);
  tg.rotateX(-Math.PI / 2);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) tp.setY(i, heightAt(tp.getX(i), tp.getZ(i)));
  tg.computeVertexNormals();
  scene.add(new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0x0a0e0a, roughness: 1 })));

  /* ---------- light ---------- */
  scene.add(new THREE.HemisphereLight(0x3a4c78, 0x070906, 0.7));
  const rim = new THREE.DirectionalLight(0xa8bcf0, 1.1);       // the sky behind him, outlining his shape
  rim.position.set(4, 7, -14);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0x8094c8, 0.4);    // faint sky fill on his back
  fill.position.set(-4, 6, 12);
  scene.add(fill);

  /* ---------- trees: drawn silhouettes framing both sides ---------- */
  const texOf = (cv) => { const t = new THREE.CanvasTexture(cv); t.anisotropy = 4; return t; };
  const broadTex = [broadleafTexture(3), broadleafTexture(17), broadleafTexture(41)].map(texOf);
  const pineTex = [pineTexture(5), pineTexture(29), pineTexture(63)].map(texOf);
  const treeMat = (tex, color, h) => new THREE.ShaderMaterial({
    transparent: true, side: THREE.DoubleSide,
    uniforms: { map: { value: tex }, uCol: { value: new THREE.Color(color) }, uTime, uSeed: { value: rand() * 10 }, uH: { value: h } },
    vertexShader: /* glsl */ `
      uniform float uTime, uSeed, uH; varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float sway = sin(uTime * .55 + uSeed) * .6 + sin(uTime * 1.27 + uSeed * 2.3) * .25;
        p.x += sway * uv.y * uv.y * uH * .006;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec3 uCol; varying vec2 vUv;
      void main() {
        vec4 t = texture2D(map, vUv);
        if (t.a < .04) discard;
        vec3 c = uCol * (.45 + 1.5 * t.r * t.r);
        float above = texture2D(map, vUv + vec2(0., .006)).a;
        c += vec3(.010, .015, .026) * t.a * (1. - above);           // the sky catches the top edges
        gl_FragColor = vec4(c, t.a);
      }`,
  });
  const tree = (kind, ndcX, depth, ndcTop, color, baseNdc = -0.46) => {
    const tex = kind === 'pine' ? pineTex[(rand() * 3) | 0] : broadTex[(rand() * 3) | 0];
    depth *= camZ / 11.5;
    const z = camZ - depth, x = xAtNdc(ndcX, depth);
    const baseY = yAtNdc(baseNdc + lift - (portrait ? 0.14 : 0), depth);   // phones: crest sits lower, hide the trunks                   // foot hidden just behind the crest
    const h = yAtNdc(ndcTop + lift, depth) - baseY;
    const w = h * (kind === 'pine' ? 384 / 768 : 512 / 640) * (0.85 + rand() * 0.3);
    const g = new THREE.PlaneGeometry(w, h);
    g.translate(0, h / 2, 0);
    const m = new THREE.Mesh(g, treeMat(tex, color, h));
    if (rand() < 0.5) m.scale.x = -1;
    m.position.set(x, baseY, z);
    scene.add(m);
  };
  // far treeline on the shoulders of the hill, hazier
  const sides = portrait ? [0.95, 1.0] : [0.55, 1.15];
  for (const s of [-1, 1]) {
    for (let i = 0; i < (portrait ? 0 : 16); i++) {
      const nx = s * (sides[0] + 0.05 + rand() * (sides[1] - sides[0] + 0.15));
      tree(rand() < 0.55 ? 'pine' : 'broad', nx, 70 + rand() * 50, -0.33 + rand() * 0.1, 0x0b1320, -0.56);
    }
  }
  // the framing trees: [kind, ndcX, depth, ndcTop, ndcBase]; the near ones run off the
  // bottom corners, the farther ones stand just behind the crest
  const layout = [
    ['broad', -1.02, 17, 0.12, -1.25], ['pine', -0.9, 24, 0.2, -1.0], ['broad', -0.8, 21, -0.02, -1.1],
    ['pine', -0.7, 30, 0.0, -0.75], ['pine', -0.6, 36, -0.14, -0.6], ['broad', -0.53, 40, -0.27, -0.52],
    ['pine', -0.46, 48, -0.3, -0.48], ['broad', -0.4, 56, -0.36, -0.46], ['broad', -1.12, 15, -0.2, -1.3],
    ['pine', 0.97, 19, 0.22, -1.2], ['broad', 0.84, 23, -0.02, -1.1], ['pine', 0.73, 29, -0.06, -0.8],
    ['pine', 0.64, 36, -0.17, -0.6], ['broad', 1.08, 17, 0.06, -1.25], ['pine', 0.56, 44, -0.28, -0.5],
    ['broad', 0.49, 52, -0.35, -0.47], ['pine', 0.43, 60, -0.38, -0.46], ['broad', 0.66, 30, -0.22, -0.9],
  ];
  for (const [k, nx, d, top, base] of layout) {
    const sx = portrait ? Math.sign(nx) * (0.86 + (Math.abs(nx) - 0.4) * 0.8) : nx;
    tree(k, sx, d, top + (rand() - 0.5) * 0.04, 0x03070a, base);
  }
  // low dark masses in the corners, down to the grass
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      tree('broad', s * (0.62 + rand() * 0.5), 13 + rand() * 6, -0.42 + rand() * 0.12, 0x030509, -1.3);
    }
  }

  /* ---------- the figure: grey jacket, khaki trousers, backpack, flashlight raised ---------- */
  const person = new THREE.Group();
  person.position.set(xP, feetY - 0.01, 0);
  person.rotation.y = 0.35;
  person.scale.x = -1;                           // mirrored: the light is held up on our left, like the photo                     // local -z is his facing: back to us, looking out over the valley
  scene.add(person);
  const silhouette = new THREE.MeshBasicMaterial({ color: 0x04060a });   // a plain silhouette against the sky
  const jacket = silhouette, jacketDark = silhouette, trousers = silhouette, dark = silhouette, boots = silhouette;
  const skin = silhouette, hairMat = silhouette;
  const capsule = (r, len, mat) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 20), mat);
  const body = new THREE.Group(); person.add(body);
  const add = (parent, m, x, y, z, rx = 0, rz = 0, ry = 0) => { m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m; };
  // legs: thigh and shin with a soft knee, boots with soles
  for (const sx of [-1, 1]) {
    add(person, capsule(0.068, 0.36, trousers), sx * 0.1, 0.7, sx > 0 ? 0.02 : 0, sx > 0 ? 0.06 : -0.02, sx * 0.06);
    add(person, capsule(0.056, 0.34, trousers), sx * 0.125, 0.3, sx > 0 ? 0.01 : 0, sx > 0 ? -0.04 : 0.02, sx * 0.04);
    const boot = capsule(0.056, 0.13, boots); boot.scale.set(1, 0.85, 1); add(person, boot, sx * 0.135, 0.06, -0.05, Math.PI / 2);
  }
  add(person, new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), trousers), 0, 0.9, 0).scale.set(0.98, 0.72, 0.74);   // hips
  // jacket body, slightly bloused, with a hem band
  const torso = new THREE.Mesh(new THREE.LatheGeometry(
    [[0, 0], [0.16, 0], [0.165, 0.04], [0.15, 0.16], [0.165, 0.32], [0.185, 0.46], [0.185, 0.53], [0.15, 0.6], [0.08, 0.645], [0, 0.65]].map(([a2, b2]) => new THREE.Vector2(a2, b2)), 36), jacket);
  torso.position.y = 0.84; torso.scale.set(1, 1, 0.66); body.add(torso);
  add(body, new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.016, 8, 36), jacketDark), 0, 0.86, 0, Math.PI / 2).scale.set(1, 0.66, 1);
  // hood lying on the shoulders and upper back
  add(body, new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.045, 12, 24), jacketDark), 0, 1.47, 0.02, Math.PI / 2);
  add(body, new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 12), jacketDark), 0, 1.42, 0.1).scale.set(1.25, 0.75, 0.55);
  add(body, new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), jacket), -0.17, 1.39, 0);
  add(body, new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 12), jacket), 0.17, 1.39, 0);
  add(body, capsule(0.043, 0.08, skin), 0, 1.53, 0);                         // neck
  const head = new THREE.Group(); head.position.set(0, 1.64, 0); body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.1, 28, 20), skin); skull.scale.set(0.9, 1.05, 1); head.add(skull);
  // a knitted beanie with a folded brim
  const beanie = add(head, new THREE.Mesh(new THREE.SphereGeometry(0.1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), dark), 0, 0.012, 0.008, -0.12);
  beanie.scale.set(0.93, 1.22, 1.02);                                         // snug, a little slouch toward the back
  add(head, new THREE.Mesh(new THREE.TorusGeometry(0.093, 0.011, 8, 30), dark), 0, 0.02, 0, Math.PI / 2).scale.set(0.95, 1.05, 1);   // slim rolled edge
  // left arm, relaxed, hand by his side
  // left arm: relaxed at his side, a little away from the body, softly bent at the elbow
  const larm = new THREE.Group(); larm.position.set(-0.185, 1.4, 0); larm.rotation.set(0.04, 0, -0.16); body.add(larm);
  add(larm, new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), jacket), 0, 0, 0);       // shoulder
  add(larm, capsule(0.053, 0.2, jacket), 0, -0.15, 0);
  const lfore = new THREE.Group(); lfore.position.set(0, -0.3, 0); lfore.rotation.set(-0.22, 0, 0.1); larm.add(lfore);
  add(lfore, new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), jacket), 0, 0, 0);      // elbow
  add(lfore, capsule(0.045, 0.19, jacket), 0, -0.13, 0);
  const lhand = add(lfore, new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), skin), 0.005, -0.29, 0.004);
  lhand.scale.set(0.75, 1.25, 0.6);
  // right arm, raised, rigged like a real arm (posed each frame): shoulder → upper arm → elbow →
  // forearm → wrist → hand holding the torch. The upper arm and forearm are solved as a two-bone
  // chain so the elbow bends naturally; the hand turns at the wrist to point the torch.
  const UPPER = 0.3, FORE = 0.27;
  const arm = new THREE.Group(); arm.position.set(0.185, 1.42, 0); body.add(arm);
  add(arm, capsule(0.056, 0.2, jacket), 0, 0.15, 0);
  add(arm, new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 10), jacket), 0, 0, 0);          // a rounded shoulder
  const fore = new THREE.Group(); body.add(fore);
  add(fore, new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), jacket), 0, 0, 0);        // the elbow
  add(fore, capsule(0.05, 0.19, jacket), 0, 0.13, 0);
  const hand = new THREE.Group(); body.add(hand);
  add(hand, new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 10), skin), 0, 0.03, 0).scale.set(0.85, 1.1, 0.75);
  add(hand, new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.024, 0.2, 16), new THREE.MeshStandardMaterial({ color: 0x2d2f33, metalness: 0.8, roughness: 0.3 })), 0, 0.1, 0);
  const tipLocal = new THREE.Vector3(0, 0.21, 0);
  const upperDir = new THREE.Vector3(), foreDir = new THREE.Vector3();
  const shoulderP = new THREE.Vector3(), elbowP = new THREE.Vector3(), wristP = new THREE.Vector3();
  const reachDir = new THREE.Vector3(), elbowPole = new THREE.Vector3(), aimB = new THREE.Vector3(), armAim = new THREE.Vector3();
  const invB = new THREE.Quaternion();

  const uPower = { value: 1 };   // the flashlight: 0 = off (while the page loads), 1 = on

  /* ---------- a quiet aura around him, shaped like him: a soft glow traced off his silhouette
     (head, beanie, raised arm and all), with slow wisps of smoke rippling along its edge.
     Each frame his silhouette is drawn into a small mask (see render), so the halo follows
     his arm as it moves. It stays where it is; the flashlight acts on it: the side it faces
     catches the light, and sweeping the beam stirs the mist a little, which then settles. ---------- */
  const uStir = { value: 0 }, uStirT = { value: 0 };
  const maskRT = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: true });
  const maskMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const uMask = { value: maskRT.texture }, uScreen = { value: new THREE.Vector2(1, 1) };
  const uFig = { value: 0.2 }, uAspect = { value: 1 };
  const aura = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.8),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime, uPower, uBeamDir, uStir, uStirT, uMask, uScreen, uFig, uAspect },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform float uTime, uPower, uStir, uStirT, uFig, uAspect; uniform vec3 uBeamDir;
        uniform sampler2D uMask; uniform vec2 uScreen; varying vec2 vUv;
        ${NOISE}
        float body(vec2 uv) { return smoothstep(.05, .45, texture2D(uMask, uv).r); }
        // how much of his silhouette lies within radius r of this point (r in screen heights)
        float near(vec2 uv, float r) {
          float s = 0.;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * .7854 + r * 40.;
            s += body(uv + vec2(cos(a) / uAspect, sin(a)) * r);
          }
          return s / 8.;
        }
        void main() {
          vec2 p = vUv * 2. - 1.;
          // Heat vapor rising off him: thin filaments lift from his shoulders, head and raised arm,
          // sway a little and thin out as they climb, slowly, the way warmth shimmers off skin
          // on a cold night. A faint glow stays close around his outline.
          float t = uTime * .022 + uStirT;
          float rise = uTime * .045 + uStirT * 2.;                         // how far the vapor has risen
          vec2 sp = gl_FragCoord.xy / uScreen;
          // tall, thin filaments drifting upward
          float fil = fbm3(vec3(p.x * 6.5, p.y * 1.4 - rise, t * .6));
          float strands = smoothstep(.44, .78, fil);
          // a slow sideways sway, larger the higher it rises
          float sway = fbm3(vec3(p.x * 2.2, p.y * 1.8 - rise * .8, t)) - .5;
          float vapor = 0.;
          for (int j = 0; j < 5; j++) {
            float fj = float(j);
            // sample his shape a little below: the glow shows above him, lifting off his outline
            vec2 off = vec2(sway * (.05 + fj * .035) / uAspect, -fj * .05) * uFig;
            vapor += near(sp + off, uFig * (.03 + fj * .012)) * (1. - fj * .18);
          }
          vapor /= 3.2;
          float rim = near(sp, uFig * .035);
          float g = rim * .22 + vapor * (.25 + strands * 1.2);
          float warm = smoothstep(.62, .8, fbm3(vec3(p.x * 4., p.y * 2. - rise, t + 9.)));
          float breath = .85 + .15 * sin(uTime * .2);
          // the side facing the light catches it
          vec2 bd = normalize(uBeamDir.xy + vec2(1e-4));
          float lit = smoothstep(-.1, 1., dot(normalize(p + vec2(1e-4)), bd));
          float glow = 1. + lit * .7 + uStir * (.3 + lit * .4);
          vec3 col = vec3(.24, .42, 1.) * g * glow + vec3(1., .5, .35) * warm * vapor * .12;
          col += vec3(.55, .65, .95) * g * strands * (lit * .15 + uStir * .08);   // whiter where the light falls
          float edge = smoothstep(1., .82, max(abs(p.x), abs(p.y)));      // never shows the plane's edge
          edge *= mix(.25, 1., smoothstep(-.62, -.1, p.y));              // little at his feet, most above his shoulders
          gl_FragColor = vec4(col * edge * breath * .85 * uPower, 1.);
        }`,
    }),
  );
  aura.position.set(person.position.x, person.position.y + 1.02, person.position.z - 0.35);
  aura.renderOrder = 1;
  scene.add(aura);
  const spill = new THREE.PointLight(0xe4ecff, 5, 7, 2);   // the flashlight lights his hair, shoulders and the grass
  scene.add(spill);

  /* ---------- the beam: bright at the lens, opening into a soft blue haze ---------- */
  const L = 55;
  const cone = (rFar, strength, fallPow, noiseAmt, edge) => {
    const g = new THREE.CylinderGeometry(rFar, 0.04, L, 96, 1, true);
    g.translate(0, L / 2, 0);
    return new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime, uPower, uStrength: { value: strength }, uFall: { value: fallPow }, uNoise: { value: noiseAmt }, uEdge: { value: edge } },
      vertexShader: /* glsl */ `
        varying vec3 vLocal; varying vec3 vN; varying vec3 vView;
        void main() {
          vLocal = position;
          vec4 wp = modelMatrix * vec4(position, 1.);
          vN = normalize(mat3(modelMatrix) * normal);
          vView = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uStrength, uFall, uNoise, uEdge, uPower;
        varying vec3 vLocal; varying vec3 vN; varying vec3 vView;
        ${NOISE}
        void main() {
          float along = clamp(vLocal.y / ${L.toFixed(1)}, 0., 1.);
          float facing = pow(abs(dot(normalize(vN), normalize(vView))), uEdge);
          float fall = pow(1. - along, uFall) * smoothstep(0., .004, along);
          float haze = 1. - uNoise * .5 + uNoise * fbm3(vLocal * .1 + vec3(0., -uTime * .3, uTime * .05));
          vec3 col = mix(vec3(.9, .92, 1.), vec3(.42, .38, 1.), smoothstep(0., .2, along));
          gl_FragColor = vec4(col * facing * fall * haze * uStrength * uPower, 1.);
        }`,
    }));
  };
  const beam = new THREE.Group();
  beam.add(cone(L * 0.2, 0.18, 3.0, 0.15, 1.3));   // wide halo
  beam.add(cone(L * 0.09, 0.32, 2.8, 0.3, 1.7));  // body
  beam.add(cone(L * 0.025, 0.3, 6.0, 0.1, 2.2));   // hot core near the lens
  scene.add(beam);

  const glow = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.15, 'rgba(230,238,255,.6)'); g.addColorStop(0.45, 'rgba(190,210,255,.12)'); g.addColorStop(1, 'rgba(180,200,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  })();
  const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glare.scale.set(0.45, 0.45, 1);
  scene.add(glare);

  /* ---------- grass: still, simple, desktop only (it's barely visible in the dark, so it's kept light:
     a third of the blades, no wind, no per-pixel noise; on a phone it isn't built at all) ---------- */
  const blades = small ? 0 : 50000;
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, -.4, .35, 0, .4, .35, 0, -.22, .7, 0, .22, .7, 0, 0, 1, 0], 3));
  bg.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const ig = new THREE.InstancedBufferGeometry().copy(bg);
  ig.instanceCount = blades;
  const off = new Float32Array(blades * 4), shp = new Float32Array(blades * 3);
  for (let i = 0; i < blades; i++) {
    const z = -1.5 + Math.pow(rand(), 0.8) * (camZ - 0.8);            // from just past the crest to near the camera
    const half = (camZ - z) * tanHalf() * camera.aspect * 1.15 + 1;
    const x = (rand() - 0.5) * 2 * half;
    off[i * 4] = x; off[i * 4 + 1] = heightAt(x, z) - 0.02; off[i * 4 + 2] = z; off[i * 4 + 3] = rand() * 6.283;
    const near = Math.max(0, (z - 3) / 8);
    const crestShort = z < 4.5 ? 0.45 + 0.55 * Math.max(0, (z - 1) / 3.5) : 1;   // short turf where he stands
    shp[i * 3] = (0.012 + rand() * 0.012 + near * 0.01) * 1.45;   // a little wider: fewer blades, same cover
    shp[i * 3 + 1] = (0.06 + rand() * 0.1 + near * 0.07) * crestShort;
    shp[i * 3 + 2] = rand();
  }
  ig.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 4));
  ig.setAttribute('aShape', new THREE.InstancedBufferAttribute(shp, 3));
  const uLamp = { value: new THREE.Vector3() };
  const grass = new THREE.Mesh(ig, new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uLamp },
    vertexShader: /* glsl */ `
      attribute vec4 aOffset; attribute vec3 aShape;
      varying float vH; varying float vTint; varying float vPatch; varying vec3 vW;
      void main() {
        vec3 p = position;
        p.x *= aShape.x; p.y *= aShape.y;
        float lean = (fract(aOffset.w * 7.13) - .5) * .9;                 // each blade leans its own way
        p.x += pow(position.y, 2.) * aShape.y * .1;
        p.z += pow(position.y, 1.6) * aShape.y * lean;
        float c = cos(aOffset.w), s = sin(aOffset.w);
        p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
        vec3 w = p + aOffset.xyz;
        vH = position.y; vTint = aShape.z; vW = w;
        vPatch = .5 + .5 * sin(aOffset.x * .9 + 1.7) * sin(aOffset.z * 1.3);   // gentle patches, per blade
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLamp; varying float vH; varying float vTint; varying float vPatch; varying vec3 vW;
      void main() {
        vec3 base = mix(vec3(.022, .032, .015), vec3(.08, .095, .042), vTint * vTint) * (.5 + vPatch);
        float d = length(vW - uLamp);
        float lamp = 1. / (1. + d * d * .3);
        vec3 col = base * (.3 + vH * 1.3);
        col += vec3(.7, .8, .95) * lamp * vH * .2;                // the flashlight's spill on the hilltop
        col += vec3(.22, .3, .5) * pow(vH, 3.) * .02;              // night sky catching the tips, faintly
        col += vec3(.05, .065, .07) * pow(vH, 4.) * vTint;           // some tips are pale and dry
        float crest = smoothstep(3., -1., vW.z);                   // the crest catches more sky
        col += vec3(.04, .05, .06) * crest * vH;
        col *= mix(.1, .85, smoothstep(13., -1., vW.z));                 // the grass sinks gradually into shadow toward us, no bright edge
        float dew = step(.9965, fract(sin(dot(floor(vW.xz * 60.), vec2(12.99, 78.23))) * 43758.5)) * smoothstep(.6, .95, vH);
        col += vec3(.6, .7, .85) * dew * (.15 + lamp * 1.2) * smoothstep(7., 0., vW.z);            // the foreground falls into shadow
        gl_FragColor = vec4(col, 1.);
      }`,
  }));
  grass.frustumCulled = false;
  if (blades) scene.add(grass);

  /* ---------- finishing: bloom, grade, grain, vignette ---------- */
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), small ? 0.45 : 0.6, 0.3, 0.6);
  composer.addPass(bloom);
  const finish = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime, uTexel: { value: new THREE.Vector2(1 / 1440, 1 / 900) }, uFocusY: { value: 0.3 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uTexel; uniform float uFocusY; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        // shallow depth of field: the grass right in front of the lens falls out of focus
        float blur = smoothstep(uFocusY - .02, uFocusY - .25, vUv.y) * 5.;
        if (blur > .05) {
          vec4 acc = c; float wsum = 1.;
          for (int i = 0; i < 12; i++) {
            float a = float(i) * 2.39996, r = sqrt(float(i) + .5) / 3.5;
            acc += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * r * blur * uTexel); wsum += 1.;
          }
          c = acc / wsum;
        }
        float lum = dot(c.rgb, vec3(.2126, .7152, .0722));
        c.rgb = mix(c.rgb, c.rgb * vec3(.98, .98, 1.08), 1. - smoothstep(.0, .25, lum));   // blue-violet shadows
        c.rgb = mix(vec3(lum), c.rgb, 1.05);
        vec2 q = vUv - .5;
        c.rgb *= 1. - q.x * q.x * .55;                                   // soft side vignette only: the sky runs clean to the top
        c.rgb += (h(vUv * 1400. + fract(uTime * 7.)) - .5) * .012;
        gl_FragColor = c;
      }`,
  });
  composer.addPass(finish);
  composer.addPass(new OutputPass());

  const resize = () => {
    const { w, h } = stageSize();
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.resolution.set(w * 0.5, h * 0.5);
    finish.uniforms.uTexel.value.set(1 / (w * dpr), 1 / (h * dpr));
    finish.uniforms.uFocusY.value = (FEET + 1) / 2 - 0.01;
    camera.aspect = w / h;
    applyLens();
    maskRT.setSize(Math.max(4, Math.round(w * dpr / 3)), Math.max(4, Math.round(h * dpr / 3)));
    uScreen.value.set(w * dpr, h * dpr);
    uAspect.value = w / h;
    camera.updateMatrixWorld();
    const feet = new THREE.Vector3(person.position.x, person.position.y, person.position.z).project(camera);
    const top = new THREE.Vector3(person.position.x, person.position.y + 1.85, person.position.z).project(camera);
    uFig.value = Math.max(0.02, (top.y - feet.y) / 2);   // his height, as a fraction of the screen
  };
  resize();
  onStageResize(resize);

  /* ---------- the light follows the pointer ---------- */
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ndc = new THREE.Vector2(0.45, 0.6);
  let lastMove = -1e9;
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    ndc.set(e.clientX / window.innerWidth * 2 - 1, -(e.clientY / window.innerHeight * 2 - 1));
    lastMove = performance.now();
  });
  // Phones: the light follows your finger, also while you scroll. Sideways it tracks the
  // finger closely; its height stays up in the sky, so a scroll never drags it down.
  const onTouch = (e) => {
    const p = e.touches[0];
    if (!p || tilt) return;
    const x = p.clientX / window.innerWidth * 2 - 1;
    ndc.set(Math.max(-1.6, Math.min(1.6, x * 1.6)), 0.45 + (1 - p.clientY / window.innerHeight) * 0.45);
    lastMove = performance.now();
  };
  window.addEventListener('touchstart', onTouch, { passive: true });
  window.addEventListener('touchmove', onTouch, { passive: true });

  // Phones: the light points where the phone points, like holding a real flashlight. We take
  // the direction the back of the phone faces (from its full orientation, so it stays steady
  // when the phone is held upright) and follow how far it turns left/right and up/down from
  // the way it was held at the start. iPhones only share motion after a tap (Apple's rule),
  // so the hint asks for one there.
  let tilt = null;
  const D = Math.PI / 180;
  const wrap = (a) => ((a + 540) % 360) - 180;
  const onOrient = (e) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    const angle = screen.orientation ? screen.orientation.angle : (window.orientation || 0);
    if (angle !== 0) return;                       // portrait only
    const a = e.alpha * D, b = e.beta * D, g = e.gamma * D;
    // the phone's back, in world space (x east, y north, z up)
    const bx = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g));
    const by = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
    const bz = -(Math.cos(b) * Math.cos(g));
    const heading = Math.atan2(bx, by) / D;                       // turning left/right
    const elev = Math.asin(Math.max(-1, Math.min(1, bz))) / D;    // tipping up/down
    if (!tilt) { tilt = { h: heading, e: elev }; hint('tilt'); }
    // the neutral pose follows very slowly, so a new way of holding the phone becomes the centre
    const dh = wrap(heading - tilt.h), de = elev - tilt.e;
    tilt.h = wrap(tilt.h + dh * 0.001); tilt.e += de * 0.001;
    // a narrow phone screen needs aim past its edges for the beam to lean well across the sky
    ndc.set(Math.max(-1.8, Math.min(1.8, dh / 22)), Math.max(0.3, Math.min(1.15, 0.72 + de / 32)));
    lastMove = performance.now();
  };
  const hintEl = document.querySelector('.hero__hint');
  const hint = (mode) => {
    if (!hintEl) return;
    hintEl.textContent = mode === 'ask' ? 'Tap, then move your phone to guide the light' : 'Move your phone to guide the light';
    hintEl.classList.add('is-tilt');
    clearTimeout(hint.t);
    if (mode === 'tilt') hint.t = setTimeout(() => hintEl.classList.add('is-done'), 5000);
  };
  if (touch && 'DeviceOrientationEvent' in window) {
    window.addEventListener('deviceorientation', onOrient);
    // No motion arriving (iPhone): ask on the next tap.
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const ask = () => {
        window.removeEventListener('click', ask);
        DeviceOrientationEvent.requestPermission()
          .then((s) => { if (s !== 'granted') hintEl?.classList.add('is-done'); })
          .catch(() => hintEl?.classList.add('is-done'));
      };
      setTimeout(() => { if (!tilt) { hint('ask'); window.addEventListener('click', ask); } }, 1500);
    }
  }
  const ray = new THREE.Raycaster();
  const aimPoint = new THREE.Vector3();
  const aim = beamDir.clone();
  const up = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3(), inv = new THREE.Quaternion(), tip = new THREE.Vector3();

  const prevDir = beamDir.clone();
  let maskLayer = false;
  const clearCol = new THREE.Color();
  let lastT = 0;
  return {
    // Switch the flashlight on or off (0..1).
    setPower(p) {
      uPower.value = p;
      glare.material.opacity = p;
      spill.intensity = 5 * p;
    },
    render(t) {
      uTime.value = reduce ? 0 : t;

      if (performance.now() - lastMove > 4000) {        // idle: a slow, breathing sweep
        ndc.set(-0.25 + Math.sin(t * 0.11) * 0.2, 0.75 + Math.sin(t * 0.07) * 0.12);
      }
      ray.setFromCamera(ndc, camera);
      aimPoint.copy(ray.ray.origin).addScaledVector(ray.ray.direction, camZ + 30);   // near enough that the beam sweeps across the sky, not away from us
      person.updateMatrixWorld(true);
      tip.copy(tipLocal); hand.localToWorld(tip);
      aim.copy(aimPoint).sub(tip).normalize();
      if (aim.y < 0.18) { aim.y = 0.18; aim.normalize(); }   // always into the sky
      beamDir.lerp(aim, reduce ? 1 : 0.05).normalize();
      // How fast the light is sweeping stirs the halo: quick to rise, slow to settle.
      const dt = Math.min(0.1, Math.max(0.001, t - lastT)); lastT = t;
      const speed = beamDir.angleTo(prevDir) / dt; prevDir.copy(beamDir);
      // (small hand tremor on a phone doesn't count, only a real sweep)
      const target = Math.min(1, Math.max(0, speed - 0.08) * 1.2);
      uStir.value += (target - uStir.value) * (target > uStir.value ? 1 - Math.exp(-dt * 4) : 1 - Math.exp(-dt * 0.7));
      if (!reduce) uStirT.value += dt * uStir.value * 0.06;

      // He breathes and shifts his weight a little; arm and head follow the light.
      const breath = reduce ? 0 : Math.sin(t * 0.9);
      body.position.y = breath * 0.005;
      body.scale.set(1 + breath * 0.006, 1, 1 + breath * 0.008);
      person.rotation.z = reduce ? 0 : Math.sin(t * 0.21) * 0.01;
      inv.copy(person.quaternion).invert();
      tmp.copy(beamDir).applyQuaternion(inv); tmp.x *= -1;   // the aim, in his own (mirrored) space
      // The body follows through: a slight turn toward the light, leaning back a touch as it rises.
      const ease = reduce ? 1 : 0.06;
      body.rotation.y += (THREE.MathUtils.clamp(-tmp.x, -1, 1) * 0.2 - body.rotation.y) * ease;
      body.rotation.x += (Math.max(0, tmp.y - 0.55) * 0.14 - body.rotation.x) * ease;
      body.updateMatrix();
      invB.copy(body.quaternion).invert();
      aimB.copy(tmp).applyQuaternion(invB);                  // the aim, relative to his torso
      // Shoulder lifts a little as the arm goes up; the hand reaches out along the aim, a bit
      // further when the light is held high overhead.
      shoulderP.set(0.185, 1.42 + Math.max(0, aimB.y) * 0.035, 0.0);
      const reach = 0.47 + Math.max(0, aimB.y) * 0.06;
      // The arm itself never points at the camera (it would vanish into his body in silhouette):
      // it reaches out to the side and up, and the wrist turns the torch the rest of the way.
      armAim.copy(aimB);
      armAim.z = Math.min(armAim.z, -0.05);
      armAim.x += 0.35;
      armAim.y = Math.max(armAim.y, 0.25);
      armAim.normalize();
      wristP.copy(shoulderP).addScaledVector(armAim, reach);
      // Two-bone solve: the elbow sits where both segments meet, bent outward, down and back.
      reachDir.subVectors(wristP, shoulderP);
      const dist = Math.min(reachDir.length(), UPPER + FORE - 0.005);
      reachDir.normalize();
      const along = (UPPER * UPPER - FORE * FORE + dist * dist) / (2 * dist);
      const out = Math.sqrt(Math.max(0, UPPER * UPPER - along * along));
      elbowPole.set(0.75, -0.55, 0.3);
      elbowPole.addScaledVector(reachDir, -elbowPole.dot(reachDir)).normalize();
      elbowP.copy(shoulderP).addScaledVector(reachDir, along).addScaledVector(elbowPole, out);
      wristP.copy(shoulderP).addScaledVector(reachDir, dist);
      arm.position.copy(shoulderP);
      upperDir.subVectors(elbowP, shoulderP).normalize();
      arm.quaternion.setFromUnitVectors(up, upperDir);
      fore.position.copy(elbowP);
      foreDir.subVectors(wristP, elbowP).normalize();
      fore.quaternion.setFromUnitVectors(up, foreDir);
      hand.position.copy(wristP);
      hand.quaternion.setFromUnitVectors(up, aimB);          // the wrist turns the torch onto the aim
      // The hanging arm sways a little with his breath and swings gently as his body turns.
      larm.rotation.z = -0.16 - breath * 0.015 + body.rotation.y * 0.15;
      larm.rotation.x = 0.04 + body.rotation.y * 0.2;
      // He looks along the light.
      head.rotation.x += (0.12 + Math.max(0, aimB.y - 0.3) * 0.6 - head.rotation.x) * ease * 1.5;
      head.rotation.y += (Math.atan2(-aimB.x, -aimB.z) * 0.35 - head.rotation.y) * ease * 1.5;

      person.updateMatrixWorld(true);
      tip.copy(tipLocal); hand.localToWorld(tip);
      beam.position.copy(tip);
      beam.quaternion.setFromUnitVectors(up, beamDir);
      glare.position.copy(tip).addScaledVector(beamDir, 0.03);
      spill.position.copy(tip).addScaledVector(beamDir, -0.15);
      uLamp.value.copy(tip);

      // the sky turns
      if (!reduce) {
        skyQ.setFromAxisAngle(pole, t * 0.0035);
        stars.quaternion.copy(skyQ);
        skyQi.copy(skyQ).invert();
        uRot.value.setFromMatrix4(rotM4.makeRotationFromQuaternion(skyQi));
      }

      // His silhouette, white on black, into the halo's mask.
      if (!maskLayer) { person.traverse((o) => o.layers.enable(1)); maskLayer = true; }
      const bg = scene.background; scene.background = null;
      renderer.getClearColor(clearCol); const clearA = renderer.getClearAlpha();
      scene.overrideMaterial = maskMat; camera.layers.set(1);
      renderer.setRenderTarget(maskRT); renderer.setClearColor(0x000000, 1); renderer.clear(); renderer.render(scene, camera);
      renderer.setRenderTarget(null); renderer.setClearColor(clearCol, clearA);
      scene.overrideMaterial = null; camera.layers.set(0); scene.background = bg;

      composer.render();
    },
  };
}

// Merge simple geometries (position + normal only) into one.
function mergeGeos(list) {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; parts.forEach((g) => { n += g.attributes.position.count; });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  parts.forEach((g) => {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
