import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { createParticles } from './particles.js';
import { setupAnnotations } from './annotations.js';
import { createBeam } from './beam.js';
import { createLoader } from './loader.js';

gsap.registerPlugin(ScrollTrigger, SplitText);

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const ease = 'expo.out';

/* ---------- smooth scroll ---------- */
let lenis = null;
if (!reduceMotion) {
  lenis = new Lenis({ lerp: 0.085 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  lenis.stop(); // held until the preloader finishes
}

// In-page links glide instead of jumping (native jump when motion is reduced).
if (lenis) $$('a[href^="#"]').forEach((a) => a.addEventListener('click', (e) => {
  const id = a.getAttribute('href');
  const target = id === '#top' ? 0 : $(id);
  if (target === null) return;
  e.preventDefault();
  lenis.scrollTo(target, { duration: 1.6 });
}));

// Nav slides away while reading down, returns when scrolling up.
const nav = $('.nav');
if (lenis) lenis.on('scroll', ({ direction, scroll }) => nav.classList.toggle('is-hidden', direction === 1 && scroll > 240));

/* ---------- particle field ---------- */
const small = () => window.innerWidth <= 720;
const count = small() ? 18000 : 44000;
const field = createParticles($('.field'), { count, reduceMotion });

// Hero: the night scene with the beam of light (beam.js). It fades out as the page
// scrolls on, and the particle field fades in from the next section.
const beamCanvas = $('.beam-field');
const beam = beamCanvas ? createBeam(beamCanvas) : null;
const heroEl = $('.hero');
const beamVeil = $('.beam-veil');
const ideaEl = $('.idea');
const ideaWords = $$('.idea .w');
ideaWords.forEach((w, k) => w.style.setProperty('--i', k));
const ideaAside = $('.idea__aside');
const ideaPin = $('.idea__pin');
let ideaStart = -1;   // when the idea sequence began playing (gsap time), -1 = not yet
// Where the eye looks: the cursor, relative to the eye (upper middle of the screen).
const look = { x: 0, y: 0, tx: 0, ty: 0 };
window.addEventListener('pointermove', (e) => {
  look.tx = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth - 0.5) * 2.2));
  look.ty = Math.max(-1, Math.min(1, -(e.clientY / window.innerHeight - 0.4) * 2.2));
});

// data-cloud = "x y scale" on desktop; data-cloud-m overrides it on phones.
// data-cloud-focus centres the cloud on a child element (e.g. the timer dial).
const anchors = $$('[data-shape]').map((el) => {
  const parse = (v) => { const [x, y, s] = v.split(' ').map(Number); return { x, y, s }; };
  return {
    el,
    shape: Number(el.dataset.shape),
    desk: parse(el.dataset.cloud),
    mob: el.dataset.cloudM ? parse(el.dataset.cloudM) : null,
    focus: el.dataset.cloudFocus ? $(el.dataset.cloudFocus, el) : null,
  };
});
const smooth = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };

// Where the cloud should be: hold each section's shape while it fills the screen,
// morph to the next one as its centre crosses the middle of the viewport.
function cloudTarget() {
  const mid = window.innerHeight / 2;
  const mobile = small();
  const fit = field ? Math.min(1, field.view.w / 8) : 1;
  const centres = anchors.map((a) => {
    const r = a.el.getBoundingClientRect();
    const c = r.top + r.height / 2;
    const pose = (mobile && a.mob) || { ...a.desk, x: mobile ? 0 : a.desk.x };
    a.x = pose.x; a.y = pose.y; a.s = pose.s;
    if (a.focus && field) {
      // Follow the element on screen, so the shape scrolls with it.
      const f = a.focus.getBoundingClientRect();
      const y = -((f.top + f.height / 2 - mid) / window.innerHeight) * field.view.h / fit;
      const x = ((f.left + f.width / 2 - window.innerWidth / 2) / window.innerWidth) * field.view.w / fit;
      a.y = Math.max(-8, Math.min(8, y));
      a.x = Math.max(-8, Math.min(8, x));
    }
    return c;
  });
  let a = anchors[0], b = a, t = 0;
  if (mid > centres[0]) {
    const i = centres.findIndex((c, k) => k > 0 && mid < c);
    if (i === -1) { a = b = anchors[anchors.length - 1]; }
    else {
      a = anchors[i - 1]; b = anchors[i];
      // Hero → second screen glides continuously (same face, moving right);
      // other sections hold their shape and morph near the boundary.
      const [h0, h1] = i === 1 ? [0.0, 1.0] : [0.18, 0.82];
      t = smooth(h0, h1, (mid - centres[i - 1]) / (centres[i] - centres[i - 1]));
    }
  }
  const lerp = (k) => a[k] + (b[k] - a[k]) * t;
  return { p: a.shape + (b.shape - a.shape) * t, x: lerp('x'), y: lerp('y'), s: lerp('s') };
}

// The three questions are drawn out of the DNA strand (see annotations.js).
const annotations = setupAnnotations({
  section: $('.questions'), field, reduceMotion, isSmall: small,
  dnaWeight: () => Math.max(0, 1 - Math.abs(cur.p - 2) * 2.5),
});

const orbit = $('.orbit');
const cur = { p: 0, x: 0, y: 0, s: 1 };
const pointer = { x: 0, y: 0 };
window.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX / window.innerWidth - 0.5;
  pointer.y = e.clientY / window.innerHeight - 0.5;
});

const aura = $('.aura');
const timerEl = $('.timer');
// "The longer you look, the more stars you see": stars accumulate over time on the
// page (≈2 min to full) and much faster while the practice timer is running.
let reveal = 0.12;
let breathPhase = 0;
let breathAmp = 0.35;

if (field) {
  const u = field.uniforms;
  Object.assign(cur, cloudTarget());

  gsap.ticker.add((time, deltaMs) => {
    const t = cloudTarget();
    const dt = Math.min(deltaMs, 100) / 1000;
    // Time-based easing: same feel at 60 Hz and 120 Hz (~0.09 per frame at 60 Hz).
    const k = reduceMotion ? 1 : 1 - Math.exp(-dt * 5.7);
    for (const key of ['p', 'x', 'y', 's']) cur[key] += (t[key] - cur[key]) * k;

    // Phones: centre everything and shrink to fit the narrow view.
    const fit = Math.min(1, field.view.w / 8);
    const mobile = small();
    u.uP.value = cur.p;
    u.uScale.value = cur.s * fit;
    u.uOffset.value.set(cur.x * fit, cur.y * fit, 0);
    // Hidden over the night scene; fades in as the first section after the hero arrives.
    const vh = window.innerHeight, sy = window.scrollY;
    const fieldIn = smooth(vh * 0.6, vh * 1.15, sy);
    u.uOpacity.value = (mobile ? 0.8 : 0.88) * fieldIn;
    // The eye: its particles come down out of the night sky, gather into a closed eye that
    // grows, and then it opens. Once open it blinks now and then.
    if (reduceMotion) {
      u.uFall.value = 0; u.uEyeGrow.value = 1; u.uEye.value = 1;
    } else {
      // Progress through the pinned idea section: 0 when it reaches the top of the screen.
      const ip = ideaEl ? (sy - ideaEl.offsetTop) / Math.max(1, ideaEl.offsetHeight - vh) : 0;
      u.uFall.value = 1 - smooth(-0.55, 0, ip);
      // Once you land on the section, the rest plays by itself, no more scrolling needed:
      // the words arrive one by one, the eye opens, "and choose." follows, then the aside.
      // Scrolling back up to the hero resets it so it can play again.
      if (ip > -0.06 && ideaStart < 0) ideaStart = time;
      if (ip < -0.5) ideaStart = -1;
      const it = ideaStart < 0 ? -1 : time - ideaStart;
      u.uEyeGrow.value = Math.max(smooth(-0.3, 0, ip), it >= 0 ? 1 : 0);
      const blinkPhase = (time % 7) / 7;
      const blink = blinkPhase > 0.96 ? Math.sin((blinkPhase - 0.96) / 0.04 * Math.PI) : 0;
      u.uEye.value = (it < 0 ? 0 : smooth(1.7, 2.8, it)) * (1 - blink * 0.92);
      ideaWords.forEach((w, k) => w.classList.toggle('is-on', it >= (k < 5 ? 0.15 + k * 0.3 : 2.9)));
      ideaAside?.classList.toggle('is-on', it >= 3.7);
      // As the eye starts turning into the DNA, its words leave too.
      if (ideaPin) ideaPin.style.opacity = (1 - smooth(1.04, 1.3, cur.p)).toFixed(3);
      look.x += (look.tx - look.x) * 0.08; look.y += (look.ty - look.y) * 0.08;   // a little lag, like a real eye
      u.uLook.value.set(look.x, look.y);
    }
    if (!reduceMotion) {
      // Scroll drives the motion; a slow idle drift keeps it alive when still.
      u.uTwist.value = sy * 0.0032 + time * 0.08;
      u.uWave.value = sy * 0.0012 + time * 0.06;
      u.uSpin.value = sy * 0.0008 + time * 0.02;
      u.uGal.value = time * 0.055 + sy * 0.00008;   // a slow, calm turn

      const v = Math.max(-60, Math.min(60, lenis?.velocity ?? 0));
      u.uVel.value += (v - u.uVel.value) * 0.12;

      u.uRot.value.y += (Math.sin(time * 0.08) * 0.1 + pointer.x * 0.12 - u.uRot.value.y) * 0.03;
      u.uRot.value.x += (pointer.y * 0.06 - u.uRot.value.x) * 0.03;

      // A slow breath (≈14 s) that deepens while someone is sitting with the timer.
      const sitting = timerEl?.dataset.state === 'running';
      breathAmp += ((sitting ? 1 : 0.35) - breathAmp) * dt * 0.8;
      breathPhase += dt * (Math.PI * 2) / (sitting ? 11 : 14);
      u.uBreath.value = Math.sin(breathPhase) * breathAmp;
      reveal = Math.min(1, reveal + dt / (sitting ? 30 : 140));
      field.glyphUniforms.uReveal.value = reveal;
    }

    // The aura sits behind whatever shape is on screen and breathes with it.
    if (aura) {
      const ax = 50 + (u.uOffset.value.x / field.view.w) * 100;
      const ay = 50 - (u.uOffset.value.y / field.view.h) * 100;
      aura.style.setProperty('--ax', `${ax.toFixed(2)}%`);
      aura.style.setProperty('--ay', `${ay.toFixed(2)}%`);
      aura.style.setProperty('--breath', (1 + u.uBreath.value * 0.08).toFixed(4));
    }

    // Words orbit the sphere only while the sphere is on screen.
    const o = Math.max(0, 1 - Math.abs(cur.p - 1) * 2.5);
    orbit.style.opacity = o.toFixed(3);
    if (o > 0) {
      const px = (u.uOffset.value.x / field.view.w) * window.innerWidth;
      const py = -(u.uOffset.value.y / field.view.h) * window.innerHeight;
      const spin = reduceMotion ? 0 : (window.scrollY * 0.03 + time * 2) % 360;
      orbit.style.transform = `translate(${px}px, ${py}px) scale(${(cur.s * fit).toFixed(3)}) rotate(${spin}deg)`;
    }

    // The night scene: fully visible at the top, gone by the end of the first screen.
    if (beam) {
      // The night scene scrolls away with the page, a little slower than the content (subtle parallax).
      const off = sy * 0.85;
      beamCanvas.style.transform = `translate3d(0, ${(-off).toFixed(1)}px, 0)`;
      if (beamVeil) beamVeil.style.transform = beamCanvas.style.transform;
      const beamVis = 1 - smooth(vh * 0.15, vh * 0.75, off);   // the whole night fades as it leaves, so no band of grass lingers
      beamCanvas.style.opacity = beamVis.toFixed(3);
      if (beamVeil) beamVeil.style.opacity = beamVis > 0.001 ? '1' : '0';
      // The question scrolls with the page and fades on its way out.
      // The dark pool behind the words leaves first, no hard edge.
      heroEl?.style.setProperty('--words', (1 - smooth(vh * 0.05, vh * 0.4, sy)).toFixed(3));
      if (beamVis > 0.001) beam.render(time);
    }
    field.render(time);
    annotations.update();
  });
} else {
  orbit.remove();
}

/* ---------- preloader + intro ---------- */
const preloader = $('.preloader');
const finishLoading = () => {
  document.body.classList.remove('is-loading');
  lenis?.start();
  ScrollTrigger.refresh();
};

if (reduceMotion) {
  preloader.remove();
  finishLoading();
} else {
  // The page opens on the night sky, his flashlight off; his name resolves out of ancient
  // signs as the page loads (see loader.js).
  beam?.setPower(0);
  const loader = createLoader($('.preloader__name'), { reduceMotion });
  const pctEl = $('.preloader__pct b');
  const progress = { v: 0 };
  const counting = gsap.to(progress, {
    v: 1, duration: 2.6, ease: 'power1.inOut',
    onUpdate: () => { loader.setProgress(progress.v); pctEl.textContent = Math.round(progress.v * 100); },
  });

  // Wait for fonts, but never hold the intro more than ~half a second past the count.
  const fontsOrTimeout = Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2300))]);
  Promise.all([fontsOrTimeout, counting.then()]).then(() => {
    // The name holds, then its letters turn back into signs and rise away while the dark
    // lifts off the land and his flashlight switches on.
    loader.finish().then(() => preloader.remove());
    gsap.timeline()
      .to('.preloader__pct', { opacity: 0, duration: 0.6, ease: 'power2.in' }, 0.2)
      .to(preloader, { opacity: 0, duration: 1.6, ease: 'power2.inOut' }, 1.3)
      .to({ p: 0 }, { p: 1, duration: 1.6, ease: 'power2.inOut', onUpdate() { beam?.setPower(this.targets()[0].p); } }, 1.8)
      .add(finishLoading, 1.6)
      .to(field ? field.uniforms.uIntro : {}, { value: 1, duration: 3.2, ease: 'power2.out' }, '-=0.9')
      .add(() => window.dispatchEvent(new Event('jr:intro')), '<0.6')
      .from(['.hero__name', '.hero__tag'], { opacity: 0, y: 10, filter: 'blur(6px)', duration: 2, ease: 'power2.out', stagger: 0.25, clearProps: 'filter' }, '<0.4')
      .from(['.hero__act', '.hero__hint'], { opacity: 0, duration: 1.6, ease: 'power2.out', stagger: 0.2 }, '<2.4')
      .from('.nav > *', { opacity: 0, duration: 1.4, ease: 'power2.out' }, '<0.6');
  });
}

/* ---------- scroll motion ---------- */
if (!reduceMotion) {
  // Headlines rise line by line out of a mask.
  document.fonts.ready.then(() => {
    $$('[data-reveal]').forEach((el) => {
      SplitText.create(el, {
        type: 'lines', mask: 'lines', linesClass: 'split-line', autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, {
          yPercent: 110, duration: 1.4, ease, stagger: 0.09,
          scrollTrigger: { trigger: el, start: 'top 82%' },
        }),
      });
    });
    ScrollTrigger.refresh();
  });

  // The handwritten question is written live: each line reveals left to right at
  // handwriting pace, one after another, with a pencil tip at the writing edge.
  (() => {
    const lines = $$('.hero2__line .hw');
    if (!lines.length) return;
    const host = $('.hero2__line');
    const tip = document.createElement('span');
    tip.className = 'hw-tip';
    host.appendChild(tip);
    lines.forEach((l) => l.style.setProperty('--reveal', 0));
    const tl = gsap.timeline({ paused: true });
    lines.forEach((line, i) => {
      const chars = line.textContent.length;
      const state = { r: 0 };
      tl.to(state, {
        r: 1, duration: chars / 11, ease: 'sine.inOut',
        onStart: () => gsap.to(tip, { opacity: 1, duration: 0.2 }),
        onUpdate: () => {
          line.style.setProperty('--reveal', state.r.toFixed(4));
          const lb = line.getBoundingClientRect(), hb = host.getBoundingClientRect();
          tip.style.left = (lb.left - hb.left + lb.width * state.r) + 'px';
          tip.style.top = (lb.top - hb.top + lb.height * 0.62) + 'px';
        },
      }, i === 0 ? 0 : '+=0.28');
    });
    tl.to(tip, { opacity: 0, duration: 0.6 });
    // Written right after the loader lifts and the night scene appears.
    window.addEventListener('jr:intro', () => tl.play(), { once: true });
  })();

  // Titles marked data-words arrive word by word, with a breath after each sentence;
  // anything marked data-after-words in the same section follows once the words are in.
  $$('[data-words]').forEach((el) => {
    const label = el.textContent.trim();
    const words = label.split(/\s+/);
    let delay = 0;
    el.setAttribute('aria-label', label);
    el.innerHTML = '';
    words.forEach((word, k) => {
      const w = document.createElement('span');
      w.className = 'w';
      w.setAttribute('aria-hidden', 'true');
      w.textContent = word;
      w.style.transitionDelay = `${delay.toFixed(2)}s`;
      el.append(w, k < words.length - 1 ? ' ' : '');
      delay += /[.!?]$/.test(word) ? 0.85 : 0.16;   // a short pause after each sentence
    });
    const after = el.parentElement.querySelector('[data-after-words]');
    if (after) after.style.transitionDelay = `${(delay + 0.3).toFixed(2)}s`;
    ScrollTrigger.create({
      trigger: el, start: 'top 80%', once: true,
      onEnter: () => {
        el.querySelectorAll('.w').forEach((w) => w.classList.add('is-on'));
        after?.classList.add('is-on');
      },
    });
  });

  // Supporting copy fades up in small groups.
  // Copy comes into focus from a soft blur, like eyes adjusting in the dark.
  gsap.set('[data-fade]', { opacity: 0, y: 24, filter: 'blur(10px)' });
  ScrollTrigger.batch('[data-fade]', {
    start: 'top 88%',
    onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 1.6, ease, stagger: 0.12, overwrite: true, clearProps: 'filter' }),
  });

  // Section labels slide in.
  $$('.label').forEach((bar) => gsap.from(bar.children, {
    opacity: 0, x: -14, duration: 1, ease, stagger: 0.08,
    scrollTrigger: { trigger: bar, start: 'top 90%' },
  }));

  // Twelve ticks fill like a progress bar.
  gsap.from('.ticks i', {
    scaleY: 0, duration: 0.7, ease: 'power3.out', stagger: 0.05,
    scrollTrigger: { trigger: '.ticks', start: 'top 85%' },
  });
}

/* ---------- cursor ---------- */
const cursor = $('.cursor');
if (window.matchMedia('(pointer: fine)').matches && !reduceMotion) {
  const xTo = gsap.quickTo(cursor, 'x', { duration: 0.45, ease: 'power3.out' });
  const yTo = gsap.quickTo(cursor, 'y', { duration: 0.45, ease: 'power3.out' });
  window.addEventListener('pointermove', (e) => {
    xTo(e.clientX); yTo(e.clientY);
    cursor.classList.add('is-on');
  });
  document.addEventListener('pointerleave', () => cursor.classList.remove('is-on'));
  document.addEventListener('pointerover', (e) => cursor.classList.toggle('is-hover', !!e.target.closest('a, button')));
} else {
  cursor.remove();
}

/* ---------- practice timer ---------- */
const timer = $('.timer');
if (timer) {
  const clock = $('.timer__clock', timer);
  const ring = $('.timer__progress', timer);
  const status = $('.timer__status', timer);
  let interval = null;
  let total = 0;
  let endAt = 0;

  const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const render = (remaining) => {
    clock.textContent = fmt(remaining);
    ring.style.strokeDashoffset = total ? String(remaining / total) : '1';
  };

  const reset = () => {
    clearInterval(interval);
    total = 0;
    timer.dataset.state = 'idle';
    status.textContent = 'Nothing to do. Nowhere to go.';
    render(420);
  };

  const start = (seconds) => {
    clearInterval(interval);
    total = seconds;
    endAt = Date.now() + seconds * 1000;
    timer.dataset.state = 'running';
    status.textContent = 'Nothing to do. Nowhere to go.';
    render(seconds);
    interval = setInterval(() => {
      const remaining = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      render(remaining);
      if (remaining === 0) {
        clearInterval(interval);
        timer.dataset.state = 'done';
        status.textContent = 'Done. Notice what’s here.';
      }
    }, 250);
  };

  $$('[data-sit]', timer).forEach((btn) => btn.addEventListener('click', () => start(Number(btn.dataset.sit))));
  $('[data-end]', timer).addEventListener('click', reset);
  reset();
}
