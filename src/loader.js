import { PERSIAN, CUNEIFORM } from './glyphs.js';

// The loading screen's name: "Justin Rezvani" written in ancient signs that flicker
// (Persian letters and Old Persian cuneiform). As the page loads, each sign settles into
// its real letter, in a scattered order, until the name reads clearly. When the page is
// ready, the letters turn back into signs one by one and rise away.

const GLYPHS = [...PERSIAN, ...CUNEIFORM];
const glyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

export function createLoader(el, { reduceMotion }) {
  const text = el.dataset.text || '';
  el.setAttribute('aria-label', text);
  el.textContent = '';
  // One group per word, so on phones the name can stack on two lines.
  const letters = text.split(' ').flatMap((word) => {
    const group = document.createElement('span');
    group.className = 'ld-word';
    group.setAttribute('aria-hidden', 'true');
    el.append(group);
    return [...word].map((ch) => {
      const s = document.createElement('span');
      s.className = 'ld';
      s.textContent = reduceMotion ? ch : glyph();
      group.append(s);
      return { el: s, ch, at: 0, swap: 0, real: reduceMotion };
    });
  });

  // Give each slot the width of its real letter, so the name is evenly spaced while the
  // signs flicker and doesn't shift when they settle.
  const fit = () => {
    const cs = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const track = parseFloat(cs.fontSize) * 0.14;
    letters.forEach((l) => { l.el.style.width = `${(ctx.measureText(l.ch.toUpperCase()).width + track).toFixed(1)}px`; });
  };
  fit();
  document.fonts?.ready.then(fit);

  // Each letter settles at its own moment, in a scattered order.
  const order = letters.map((_, i) => i).sort(() => Math.random() - 0.5);
  order.forEach((i, k) => { letters[i].at = 0.1 + (k / letters.length) * 0.82; });

  let progress = 0, raf = 0, leaveStart = 0, done = null;

  const tick = (now) => {
    letters.forEach((l, k) => {
      const out = leaveStart && now > leaveStart + k * 60;
      if (out) {
        if (l.real) { l.real = false; l.el.classList.remove('is-real'); l.el.classList.add('is-out'); }
      } else if (!l.real && progress >= l.at) {
        l.real = true;
        l.el.textContent = l.ch;
        l.el.classList.add('is-real');
        return;
      }
      if (!l.real && now > l.swap) {                // a sign flickers to the next one
        l.el.textContent = glyph();
        l.swap = now + 70 + Math.random() * 110;
      }
    });
    if (leaveStart && now > leaveStart + letters.length * 60 + 1200) { done?.(); return; }
    raf = requestAnimationFrame(tick);
  };
  if (!reduceMotion) raf = requestAnimationFrame(tick);

  return {
    setProgress(p) { progress = Math.min(1, Math.max(0, p)); },
    // Resolves once every letter has turned back into a sign and risen away.
    finish() {
      if (reduceMotion) return Promise.resolve();
      leaveStart = performance.now() + 450;           // hold the finished name for a breath
      return new Promise((resolve) => { done = () => { cancelAnimationFrame(raf); resolve(); }; });
    },
  };
}
