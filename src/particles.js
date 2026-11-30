import * as THREE from 'three';
import { glyphAtlas, GRID } from './glyphs.js';
import { stageSize, onStageResize } from './viewport.js';
import { rng, figure, eye, ribbon, spiral, fingerprint, ring, wave, book } from './shapes.js';

// Shape order must match the data-shape indices in index.html.
const SHAPES = [figure, eye, ribbon, spiral, fingerprint, ring, wave, book, spiral];

const vertex = /* glsl */ `
  ${SHAPES.map((_, i) => `attribute vec3 aP${i};`).join('\n  ')}
  attribute vec4 aRand;

  uniform float uP;        // scroll progress through the shapes (0..${SHAPES.length - 1})
  uniform float uTime;
  uniform float uIntro;    // 0 = scattered, 1 = assembled
  uniform float uMotion;   // 0 when the visitor prefers reduced motion
  uniform float uSize;
  uniform float uPixelRatio;
  uniform vec2  uMouse;    // pointer in world units at z = 0
  uniform vec2  uRot;
  uniform vec3  uOffset;
  uniform float uScale;
  uniform float uTwist;    // DNA rotation around its own axis (driven by scroll)
  uniform float uWave;     // wave travelling along the DNA (driven by scroll)
  uniform float uSpin;     // scroll-linked spin for the round shapes
  uniform float uVel;      // smoothed scroll velocity, stretches particles into streaks
  uniform float uBreath;   // -1..1 slow breath; swells the practice ring
  uniform float uFaceTurn; // radians the face has turned (driven by scroll through the hero)
  uniform float uGal;      // galaxy rotation clock
  uniform float uBookOpen; // 0 = closed, 1 = open flat
  uniform float uBookFlip; // how many pages have turned (0..PAGES, fractional)
  uniform float uEye;      // 0 = eye closed, 1 = open
  uniform float uEyeGrow;  // 0..1, the eye scales up as it arrives
  uniform float uFall;     // 1 = particles still up in the night sky, 0 = settled into the shape
  uniform vec2  uLook;     // where the eye looks: -1..1 toward the cursor

  varying float vAlpha;

  float hash(float n) { return fract(sin(n) * 43758.5453123); }

  mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
  mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
  mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }

  // The DNA is rebuilt every frame from parameters (t along the axis, s, kind), so
  // scrolling can twist it. Two backbones offset by ~130° (major and minor grooves,
  // like real DNA) and base-pair bars bridging them, ten per turn.
  vec3 dnaStrand(float t, float phase) {
    float a = t * 7.4 + uTwist + phase;
    return vec3(t * 8.8, cos(a), sin(a));
  }
  vec3 dna(vec3 q) {
    float t = q.x;
    vec3 A = dnaStrand(t, 0.);
    vec3 B = dnaStrand(t, 2.3);
    vec3 p;
    if (q.z < 0.5) p = A + vec3(0., q.y, q.y * 0.8) * 0.055;          // backbone A (thin tube)
    else if (q.z < 1.5) p = B + vec3(0., q.y, q.y * 0.8) * 0.055;     // backbone B
    else p = mix(A, B, q.y);                                          // base pair bar
    p.y += sin(t * 1.6 + uWave) * 0.35;                               // a gentle drift of the axis
    return rotZ(0.32) * p;
  }

  // Galaxy: inner stars orbit faster than outer ones, so the arms slowly wind;
  // then the disc is tilted toward the viewer.
  vec3 galaxy(vec3 p) {
    float r = length(p.xz);
    float a = uGal / (0.45 + r * 0.55);
    p.xz = mat2(cos(a), sin(a), -sin(a), cos(a)) * p.xz;
    // Seen at an angle, not flat on, swaying very slowly as it turns.
    return rotZ(0.32) * rotX(1.02 + sin(uGal * 0.25) * 0.05) * rotY(sin(uGal * 0.18) * 0.12) * p;
  }

  // A sheet hinged at the spine (x = 0), turned by angle a (0 = lying on the right,
  // pi = lying on the left); s runs from the spine to the outer edge.
  vec3 sheet(float s, float t, float a, float lift, float curl) {
    float W = 2.7, H = 3.9;
    vec3 dir = vec3(cos(a), 0., sin(a));
    vec3 nrm = vec3(-sin(a), 0., cos(a));
    return dir * s * W + nrm * (lift + curl * sin(s * 3.14159)) + vec3(0., (0.5 - t) * H, 0.);
  }
  vec3 bookShape(vec3 q) {
    float s = q.x, t = q.y, part = floor(q.z), d = fract(q.z);
    float open = uBookOpen;
    vec3 p;
    if (part < 0.5) {
      p = sheet(s, t, 0., -d * 0.42, 0.);                          // back block (right)
    } else if (part < 1.5) {
      float a = mix(0.0, 3.08, open);                             // front cover swings over to the left
      p = sheet(s, t, a, 0.05 + d * 0.04, 0.);
    } else {
      float k = part - 2.;                                         // a single page
      float f = clamp(uBookFlip - k, 0., 1.);
      f = f * f * (3. - 2. * f);
      float a = mix(0.02 + k * 0.004, 3.06 - k * 0.004, f) * step(0.001, open);
      float curl = sin(f * 3.14159) * 0.55;                        // pages bend as they travel
      p = sheet(s, t, a, d * 0.02, curl);
    }
    // Closed: centre the book and show it three-quarter on. Open: centre on the spine, lie back.
    p.x -= 1.35 * (1. - open);
    return rotX(mix(0.08, 0.5, open)) * rotY(mix(-0.55, -0.08, open)) * p;
  }

  // The eye: almond lids that meet in a soft downward curve when closed; the iris and
  // pupil are held between the lids, so they fold onto the lash line until it opens.
  float lidU(float x, float o) { return mix(-0.2, 1.0, o) * pow(max(1. - x * x, 0.), 0.85); }
  float lidL(float x, float o) { return mix(-0.2, -0.62, o) * pow(max(1. - x * x, 0.), 0.9); }
  vec3 eyeShape(vec3 q) {
    float u = q.x, v = q.y, kind = q.z;
    float o = smoothstep(0., 1., uEye);
    float W = 3.3, H = 1.5;
    vec3 p;
    if (kind < 0.5) p = vec3(u * W, lidU(u, o) * H + v * 0.045, 0.);
    else if (kind < 1.5) p = vec3(u * W, lidL(u, o) * H + v * 0.04, 0.);
    else if (kind < 3.5) {
      vec2 c = kind < 2.5 ? vec2(cos(u), sin(u)) * (0.4 + v * 0.6) * 1.22 : vec2(cos(u), sin(u)) * v * 0.46;
      c += uLook * vec2(1.25, 0.45) * o;                         // the iris follows the cursor
      c.y = clamp(c.y, lidL(c.x / W, o) * H, lidU(c.x / W, o) * H);
      p = vec3(c, kind < 2.5 ? 0.1 : 0.15);
    } else {
      float y0 = lidU(u, o) * H;
      vec2 dir = normalize(vec2(u * 0.7, mix(-1., 1., o)));   // closed: lashes droop; open: they lift
      p = vec3(u * W + dir.x * v * 0.42, y0 + dir.y * v * 0.42, 0.);
    }
    return p * mix(0.5, 1., smoothstep(0., 1., uEyeGrow));
  }

  vec3 shape(float i) {
    if (i < 0.5) return rotY(uFaceTurn) * rotX(uFaceTurn * -0.12) * aP0; // face turns away as you scroll
    if (i < 1.5) return eyeShape(aP1);                    // the eye arrives closed, grows, then opens
    if (i < 2.5) return dna(aP2);                         // DNA twists
    if (i < 3.5) return galaxy(aP3);                      // the teachers' galaxy turns
    if (i < 4.5) return aP4;
    if (i < 5.5) return rotZ(-uSpin * 0.8) * aP5 * (1. + uBreath * 0.09); // ring rolls and breathes
    if (i < 6.5) return aP6 + vec3(0., sin(aP6.x * 0.9 + uWave * 1.4) * 0.25, 0.); // waves roll
    if (i < 7.5) return bookShape(aP7);                     // book opens, pages turn
    return galaxy(aP8);                                    // galaxy turns
  }

  void main() {
    float i0 = floor(uP);
    float f = uP - i0;

    // Each particle leaves a little later than the last, so shapes dissolve rather than slide.
    float lp = clamp(f * 1.5 - aRand.x * 0.5, 0., 1.);
    lp = lp * lp * (3. - 2. * lp);
    vec3 pos = mix(shape(i0), shape(i0 + 1.), lp);

    // Mid-transition: drift outward and slice into horizontal bands.
    float tr = sin(3.14159 * lp) * uMotion;
    vec3 dir = normalize(vec3(sin(aRand.z * 40.), cos(aRand.y * 40.), sin(aRand.w * 40.)) + 1e-4);
    pos += dir * tr * (0.12 + aRand.y * 0.3);
    // Soft swirl: mid-transition the cloud turns like smoke around its centre,
    // inner particles faster than outer ones, then settles into the next shape.
    float swirl = tr * (0.6 + aRand.x * 0.4) / (1. + length(pos.xy) * 0.35);
    pos.xy = mat2(cos(swirl), sin(swirl), -sin(swirl), cos(swirl)) * pos.xy;

    // Breathing.
    float t = uTime * uMotion;
    pos += 0.035 * vec3(sin(t * 0.6 + aRand.x * 30.), cos(t * 0.5 + aRand.y * 30.), sin(t * 0.4 + aRand.z * 30.));

    // Fast scrolling stretches the cloud into vertical streaks.
    pos.y += uVel * (aRand.y - 0.5) * 0.008 * uMotion; // calm: barely any streak

    pos = rotY(uRot.y) * rotX(uRot.x) * pos;
    pos = pos * uScale + uOffset;

    // Coming down from the night sky: each particle starts high and scattered, and drifts
    // down into place, some a little later than others.
    float fl = clamp(uFall * 1.35 - aRand.z * 0.35, 0., 1.);
    fl = fl * fl;
    pos += vec3((aRand.x - 0.5) * 18. * fl, fl * (7. + aRand.y * 9.), (aRand.w - 0.5) * 4. * fl);

    // Intro: particles gather from a wide scatter.
    float ip = clamp(uIntro * 1.6 - aRand.y * 0.6, 0., 1.);
    ip = 1. - pow(1. - ip, 3.);
    vec3 far = (aRand.xyz - 0.5) * vec3(22., 14., 10.);
    pos = mix(far, pos, ip);

    // Pointer pushes particles aside.
    vec2 d = pos.xy - uMouse;
    float dist = length(d);
    pos.xy += normalize(d + 1e-4) * smoothstep(0.6, 0., dist) * 0.18 * uMotion; // a gentle stir, not a hole

    vec4 mv = modelViewMatrix * vec4(pos, 1.);
    gl_Position = projectionMatrix * mv;
    // The face uses big soft points so its tones blend smoothly under the glyph grid;
    // every other shape uses fine points so lines (like the DNA strands) stay crisp.
    float faceness = 1. - clamp(uP, 0., 1.);
    float size = uSize * mix(1., 2.7, faceness);
    gl_PointSize = size * uPixelRatio * (0.5 + aRand.w) * (10. / -mv.z);
    vAlpha = (0.16 + 0.6 * aRand.w) * ip;
  }
`;

// Points are drawn white and additive into an offscreen buffer; their summed
// brightness is what the glyph pass reads.
const fragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vec3(1.), a * vAlpha);
  }
`;

// Glyph pass (the Tailor'd-style "ASCII" look): the screen is cut into a grid of
// cells; each cell measures how much particle light is under it and, if lit,
// draws one Persian or cuneiform sign at that brightness. Signs swap now and then.
const glyphVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }
`;
const glyphFragment = /* glsl */ `
  uniform sampler2D uScene;
  uniform sampler2D uAtlas;
  uniform vec2 uRes;       // drawing-buffer size in device pixels
  uniform float uCell;     // cell size in device pixels
  uniform float uTime;
  uniform vec3 uColor;     // bone: shadows and mid-tones
  uniform vec3 uGold;      // candle gold: the brightest signs, and wherever the cursor-light falls
  uniform float uOpacity;
  uniform float uDust;     // how much of the raw particle dust shows through
  uniform float uGain;     // brightness boost before choosing which cells light up
  uniform vec3 uLight;     // cursor light: xy in device px (origin bottom-left), z = strength 0..1
  uniform float uLightR;   // light radius in device px
  uniform float uReveal;   // 0..1, how many stars have appeared ("the longer you look...")
  uniform float uScrollPx; // scroll offset in device px, for star parallax
  uniform float uDpr;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec2 frag = vUv * uRes;
    vec2 cell = floor(frag / uCell);
    vec2 c = (cell + 0.5) * uCell / uRes;
    vec2 o = vec2(uCell * 0.3) / uRes;
    float b = (2. * texture2D(uScene, c).r
      + texture2D(uScene, c + vec2(o.x, o.y)).r + texture2D(uScene, c + vec2(-o.x, o.y)).r
      + texture2D(uScene, c + vec2(o.x, -o.y)).r + texture2D(uScene, c + vec2(-o.x, -o.y)).r) / 6. * uGain;

    // Candle light around the cursor: brightens and gilds the signs it falls on.
    float lightD = length((cell + 0.5) * uCell - uLight.xy);
    float light = uLight.z * smoothstep(uLightR, 0., lightD);
    b *= 1. + light * 0.6;

    float glyph = 0.;
    float gild = 0.;
    if (b > 0.04) {
      // Atlas runs light -> dense ink, so brighter cells get heavier signs.
      // Each cell wanders within its tone band, swapping signs every few seconds.
      float h = hash(cell);
      float n = ${GRID * GRID}.;
      float tone = clamp(b, 0., 1.);
      float wander = floor(mod(h * 7. + floor(uTime * 0.12 + h * 11.), 6.));
      float idx = clamp(floor(tone * (n - 10.) + wander * 1.8), 0., n - 1.);
      // Sample the exact texel: the atlas is drawn at cell size, read with no filtering.
      vec2 local = (floor(mod(frag, uCell)) + 0.5) / uCell;
      vec2 cc = vec2(mod(idx, ${GRID}.), floor(idx / ${GRID}.));
      vec2 uv = vec2((cc.x + local.x) / ${GRID}., 1. - (cc.y + 1. - local.y) / ${GRID}.);
      glyph = texture2D(uAtlas, uv).r * (0.1 + 0.9 * smoothstep(0.04, 0.7, b));
      // A few signs in the brightest areas burn gold; the cursor gilds everything it touches.
      gild = clamp(light * 0.6, 0., 1.); // calm: gold only where the cursor-light falls
    }
    float dust = texture2D(uScene, vUv).r * uDust;
    float a = clamp(max(glyph, dust), 0., 1.) * uOpacity;
    vec3 col = mix(uColor, uGold, gild) * a;

    // Stars: sparse points on a fine grid that drift slower than the page.
    // More appear the longer you stay (uReveal); each twinkles on its own rhythm.
    vec2 sp = frag + vec2(0., uScrollPx * 0.12);
    float sc = 3. * uDpr;
    vec2 scell = floor(sp / sc);
    float sh = hash(scell + 17.);
    float density = mix(0.0005, 0.0018, uReveal);
    if (sh > 1. - density && glyph < 0.05) {
      vec2 sl = mod(sp, sc) - sc * 0.5;
      float dot_ = smoothstep(uDpr * 1.1, 0., length(sl));
      float tw = 0.6 + 0.4 * sin(uTime * (0.3 + hash(scell) * 0.6) + sh * 60.);
      float sa = dot_ * tw * (0.35 + 0.65 * hash(scell + 3.)) * 0.85;
      vec3 scol = mix(vec3(0.82, 0.86, 1.0), uGold, step(0.85, hash(scell + 9.)));
      col += scol * sa;
      a = max(a, sa);
    }
    gl_FragColor = vec4(col, a); // premultiplied
  }
`;

export function createParticles(canvas, { count, reduceMotion }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null; // no WebGL: the page still works without the cloud
  }
  const dpr = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(dpr);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.z = 10;

  const geo = new THREE.BufferGeometry();
  const built = new Map();   // the same generator in two slots (the galaxy) is built once
  SHAPES.forEach((fn, i) => {
    if (!built.has(fn)) built.set(fn, new THREE.BufferAttribute(fn(count), 3));
    geo.setAttribute(`aP${i}`, built.get(fn));
  });
  const r = rng(99);
  const rand = new Float32Array(count * 4);
  for (let i = 0; i < rand.length; i++) rand[i] = r();
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 4));
  geo.setAttribute('position', geo.getAttribute('aP0')); // three needs one; bounds only
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);

  const uniforms = {
    uP: { value: 0 },
    uTime: { value: 0 },
    uIntro: { value: reduceMotion ? 1 : 0 },
    uMotion: { value: reduceMotion ? 0 : 1 },
    uSize: { value: 1.6 },
    uPixelRatio: { value: dpr },
    uMouse: { value: new THREE.Vector2(99, 99) },
    uRot: { value: new THREE.Vector2() },
    uOffset: { value: new THREE.Vector3() },
    uScale: { value: 1 },
    uTwist: { value: 0 },
    uWave: { value: 0 },
    uSpin: { value: 0 },
    uVel: { value: 0 },
    uBreath: { value: 0 },
    uFaceTurn: { value: 0 },
    uGal: { value: 0 },
    uBookOpen: { value: 0 },
    uBookFlip: { value: 0 },
    uEye: { value: 0 },
    uEyeGrow: { value: 0 },
    uFall: { value: 0 },
    uLook: { value: new THREE.Vector2() },
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: vertex, fragmentShader: fragment, uniforms,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  scene.add(new THREE.Points(geo, mat));

  // Offscreen buffer for the particles, then a full-screen glyph pass.
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  let atlas = null;
  const atlasCtl = glyphAtlas(() => { if (atlas) { atlas.dispose(); atlas.needsUpdate = true; } });
  atlas = new THREE.CanvasTexture(atlasCtl.canvas);
  atlas.minFilter = atlas.magFilter = THREE.NearestFilter;
  atlas.generateMipmaps = false;
  const glyphUniforms = {
    uScene: { value: target.texture },
    uAtlas: { value: atlas },
    uRes: { value: new THREE.Vector2() },
    uCell: { value: 12 },
    uTime: { value: 0 },
    uColor: { value: new THREE.Color('#f2ede4') },
    uOpacity: { value: 1 },
    uDust: { value: 0 },
    uGain: { value: 0.62 },
    uGold: { value: new THREE.Color('#d6453a') },
    uLight: { value: new THREE.Vector3(-9999, -9999, 0) },
    uLightR: { value: 200 * dpr },
    uReveal: { value: 0.12 },
    uScrollPx: { value: 0 },
    uDpr: { value: dpr },
  };
  const glyphScene = new THREE.Scene();
  const quad = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ vertexShader: glyphVertex, fragmentShader: glyphFragment, uniforms: glyphUniforms, depthTest: false, depthWrite: false }),
  );
  quad.frustumCulled = false;
  glyphScene.add(quad);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // World units visible at z = 0, used to convert pixels <-> world.
  const view = { w: 1, h: 1 };
  const stage = { w: 1, h: 1 };
  const resize = () => {
    const { w, h } = stageSize();
    stage.w = w; stage.h = h;
    renderer.setSize(w, h, false);
    target.setSize(Math.round(w * dpr), Math.round(h * dpr));
    glyphUniforms.uRes.value.set(Math.round(w * dpr), Math.round(h * dpr));
    // Cells: ~11px on desktop, ~9px on phones (in CSS pixels).
    glyphUniforms.uCell.value = Math.round((w <= 720 ? 9 : 10) * dpr);
    atlasCtl.setCell(glyphUniforms.uCell.value);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    view.h = 2 * camera.position.z * Math.tan((camera.fov * Math.PI) / 360);
    view.w = view.h * camera.aspect;
  };
  resize();
  onStageResize(resize);

  const mouse = { x: 99, y: 99 };
  const light = { x: -9999, y: -9999, on: 0, target: 0 };
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      light.x = e.clientX * dpr;
      light.y = (stage.h - e.clientY) * dpr;
      light.target = 1;
    }
    mouse.x = (e.clientX / stage.w - 0.5) * view.w;
    mouse.y = -(e.clientY / stage.h - 0.5) * view.h;
  });
  document.addEventListener('pointerleave', () => { mouse.x = mouse.y = 99; light.target = 0; });

  // CPU mirror of dna() + the cloud transform in the vertex shader, so HTML can
  // point at a spot on the strand. t: -1..1 along it, s: -1..1 across it.
  const v3 = new THREE.Vector3();
  const dnaScreen = (t, s) => {
    const a = t * 7.4 + uniforms.uTwist.value + (s < 0 ? 2.3 : 0);
    let x = t * 8.8;
    let y = Math.cos(a) + Math.sin(t * 1.6 + uniforms.uWave.value) * 0.35;
    let z = Math.sin(a);
    const cz = Math.cos(0.32), sz = Math.sin(0.32);
    [x, y] = [cz * x - sz * y, sz * x + cz * y];
    const rx = uniforms.uRot.value.x, ry = uniforms.uRot.value.y;
    [y, z] = [Math.cos(rx) * y - Math.sin(rx) * z, Math.sin(rx) * y + Math.cos(rx) * z];
    [x, z] = [Math.cos(ry) * x + Math.sin(ry) * z, -Math.sin(ry) * x + Math.cos(ry) * z];
    const k = uniforms.uScale.value, o = uniforms.uOffset.value;
    v3.set(x * k + o.x, y * k + o.y, z * k + o.z).project(camera);
    return { x: (v3.x * 0.5 + 0.5) * stage.w, y: (-v3.y * 0.5 + 0.5) * stage.h, front: z > 0 };
  };

  // Opacity and timing live on the glyph pass now; keep uniforms.uOpacity working.
  Object.defineProperty(uniforms, 'uOpacity', { value: glyphUniforms.uOpacity });

  return {
    uniforms,
    glyphUniforms,
    view,
    dnaScreen,
    // Replace a shape's points later (e.g. once the portrait has loaded).
    setShape(i, arr) {
      const attr = geo.getAttribute(`aP${i}`);
      attr.array.set(arr.subarray(0, attr.array.length));
      attr.needsUpdate = true;
    },
    render(time) {
      uniforms.uTime.value = time;
      uniforms.uMouse.value.x += (mouse.x - uniforms.uMouse.value.x) * 0.12;
      uniforms.uMouse.value.y += (mouse.y - uniforms.uMouse.value.y) * 0.12;
      glyphUniforms.uTime.value = time * uniforms.uMotion.value;
      glyphUniforms.uScrollPx.value = window.scrollY * dpr;
      light.on += (light.target * uniforms.uMotion.value - light.on) * 0.06;
      const L = glyphUniforms.uLight.value;
      L.x += (light.x - L.x) * 0.2; L.y += (light.y - L.y) * 0.2; L.z = light.on;
      // Face (soft, dense points) needs little gain; the fine-point shapes need more.
      const faceness = 1 - Math.min(1, Math.max(0, uniforms.uP.value));
      glyphUniforms.uGain.value = 1.8 + (0.62 - 1.8) * faceness;
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(glyphScene, flat);
    },
  };
}
