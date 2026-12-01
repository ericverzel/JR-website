import { gsap } from 'gsap';

const NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// The three questions hang off points on the DNA strand. Each frame we project
// those points to the screen and redraw the lines, so they twist with the helix.
// While the section is pinned, scrolling draws each line out of the strand and
// writes its question in. Only one question is on screen at a time: before the
// next one grows, the current one fades and its line pulls back into the strand.
export function setupAnnotations({ section, field, reduceMotion, isSmall, dnaWeight }) {
  const pin = section.querySelector('.questions__pin');
  const svg = section.querySelector('.questions__lines');
  const counter = section.querySelector('.questions__count');
  const qs = [...section.querySelectorAll('.q')];

  if (!field) {
    section.classList.add('is-static'); // no WebGL: plain stacked list
    return { update() {} };
  }

  // Wrap every word of a question (keeping highlighted words inside their span) so the
  // words can appear one after another.
  const splitWords = (el) => {
    const words = [];
    const walk = (node) => {
      [...node.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) { frag.append(part); return; }
            const w = document.createElement('span');
            w.className = 'qw';
            w.textContent = part;
            words.push(w);
            frag.append(w);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) walk(n);
      });
    };
    walk(el);
    return words;
  };

  const items = qs.map((el) => {
    const g = document.createElementNS(NS, 'g');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('pathLength', '1');
    path.style.strokeDasharray = '1';
    const halo = document.createElementNS(NS, 'circle');
    halo.setAttribute('class', 'halo');
    halo.setAttribute('r', '9');
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('class', 'dot');
    dot.setAttribute('r', '3');
    g.append(path, halo, dot);
    svg.append(g);
    return {
      el, path, halo, dot, words: splitWords(el.querySelector('.q__text')),
      t: Number(el.dataset.t), s: Number(el.dataset.s), up: el.dataset.side === 'up',
      x: null, y: null,
      // line: 0..1 drawn, text: 0..1 revealed
      st: reduceMotion ? { line: 1, text: 1 } : { line: 0, text: 0 },
    };
  });

  if (!reduceMotion) {
    (() => {
      items.forEach((it) => Object.assign(it.st, { line: 0, text: 0 }));
      // Each question gets a 1.2-long slot: grow (0–0.6), hold, then leave (0.85–1.2).
      const slot = 1.2;
      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: section, start: 'top top', end: '+=300%', pin: true, scrub: 1, anticipatePin: 1,
          onUpdate: (self) => {
            const n = Math.min(3, 1 + Math.floor(self.progress * 3));
            if (counter) counter.textContent = `0${n} / 03`;
          },
        },
      });
      items.forEach((it, i) => {
        const at = i * slot;
        tl.to(it.st, { line: 1, duration: 0.45, ease: 'power2.inOut' }, at)
          .to(it.st, { text: 1, duration: 0.45, ease: 'power2.out' }, at + 0.3);
        if (i < items.length - 1) {
          tl.to(it.st, { text: 0, duration: 0.2, ease: 'power2.in' }, at + 0.85)
            .to(it.st, { line: 0, duration: 0.3, ease: 'power2.in' }, at + 0.95);
        }
      });
      tl.to({}, { duration: 0.5 }); // hold on the last question
    })();
  }

  return {
    update() {
      const w = dnaWeight();
      const phone = isSmall();
      svg.style.opacity = w.toFixed(3);
      const rect = pin.getBoundingClientRect();
      const vw = window.innerWidth;
      const pad = Math.max(20, vw * 0.03);

      items.forEach((it) => {
        // On a phone the strand runs past both edges of the screen: anchor nearer the middle.
        const p = field.dnaScreen(phone ? it.t * 0.6 : it.t, it.s);
        const dx = p.x - rect.left;
        const dy = p.y - rect.top;
        let edgeY = rect.height * (phone ? (it.up ? 0.26 : 0.72) : (it.up ? 0.27 : 0.75));
        // always a clear stretch of line between the strand and the question
        const minLine = rect.height * 0.12;
        edgeY = it.up ? Math.min(edgeY, dy - minLine) : Math.max(edgeY, dy + minLine);
        const lw = it.el.offsetWidth;
        const lh = it.el.offsetHeight;

        // Label sits just past the line's elbow (centred on phones); eased so it glides.
        const tx = phone ? (vw - lw) / 2 : clamp(dx - lw / 2, pad, vw - lw - pad);   // centred over its line
        const ty = it.up ? edgeY - lh - 16 : edgeY + 16;
        it.x = it.x === null ? tx : it.x + (tx - it.x) * 0.12;
        it.y = it.y === null ? ty : it.y + (ty - it.y) * 0.12;
        it.el.style.transform = `translate(${it.x.toFixed(1)}px, ${it.y.toFixed(1)}px)`;

        // Line: straight up/down out of the strand to the question.
        it.path.setAttribute('d', `M${dx.toFixed(1)},${dy.toFixed(1)} V${edgeY.toFixed(1)}`);
        it.path.style.strokeDashoffset = String(1 - it.st.line);
        const on = clamp(it.st.line * 4, 0, 1);
        for (const c of [it.dot, it.halo]) { c.setAttribute('cx', dx.toFixed(1)); c.setAttribute('cy', dy.toFixed(1)); }
        it.dot.style.opacity = String(on);
        it.halo.style.opacity = String(on * (0.25 + 0.25 * Math.sin(performance.now() / 400)));
        it.halo.setAttribute('r', String(6 + 6 * on));

        it.path.style.opacity = String(0.7 * clamp(it.st.line * 3, 0, 1));
        it.el.style.opacity = String(w);
        // Words arrive one after another as the question is written in.
        const n = it.words.length;
        it.words.forEach((word, k) => {
          const a = clamp(it.st.text * (n + 1.5) - k, 0, 1);
          word.style.opacity = a.toFixed(3);
          word.style.transform = `translateY(${((1 - a) * 0.3).toFixed(3)}em)`;
          word.style.filter = a < 1 ? `blur(${((1 - a) * 6).toFixed(1)}px)` : '';
        });
      });
    },
  };
}
