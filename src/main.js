import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- motion ---------- */
if (!reduceMotion) {
  const ease = 'expo.out';

  // Hero: headline lines slide up from their masks, then the aside fades in.
  gsap.timeline({ delay: 0.15 })
    .from('.hero__title .line > span', { yPercent: 110, duration: 1.2, ease, stagger: 0.12 })
    .from('.hero__meta > *', { opacity: 0, y: 10, duration: 0.8, ease, stagger: 0.1 }, '-=0.9')
    .from('.hero__aside', { opacity: 0, y: 24, duration: 1, ease }, '-=0.8')
    .from('.hero__placeholder', { opacity: 0, scale: 0.92, duration: 1.6, ease }, 0);

  // Hero visual drifts up and fades as you scroll past.
  gsap.to('.hero__visual', {
    yPercent: -18, opacity: 0.2, ease: 'none',
    scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
  });

  // Section headlines.
  gsap.utils.toArray('[data-reveal]').forEach((el) => {
    gsap.from(el, {
      y: 70, opacity: 0, duration: 1.2, ease,
      scrollTrigger: { trigger: el, start: 'top 85%' },
    });
  });

  // Supporting elements, batched so siblings stagger together.
  gsap.set('[data-fade]:not(.hero__aside)', { opacity: 0, y: 28 });
  ScrollTrigger.batch('[data-fade]:not(.hero__aside)', {
    start: 'top 88%',
    onEnter: (els) => gsap.to(els, { opacity: 1, y: 0, duration: 1, ease, stagger: 0.1, overwrite: true }),
  });

  // Section bars draw in.
  gsap.utils.toArray('.section__bar').forEach((bar) => {
    gsap.from(bar.children, {
      opacity: 0, x: -12, duration: 0.8, ease, stagger: 0.08,
      scrollTrigger: { trigger: bar, start: 'top 90%' },
    });
  });

  // Twelve ticks fill like a progress bar.
  gsap.from('.ticks i', {
    scaleY: 0, duration: 0.6, ease: 'power3.out', stagger: 0.05,
    scrollTrigger: { trigger: '.ticks', start: 'top 85%' },
  });

  // Book cover tilts as it passes.
  gsap.fromTo('.book__cover', { rotate: -8, y: 40 }, {
    rotate: 2, y: -40, ease: 'none',
    scrollTrigger: { trigger: '.book', start: 'top bottom', end: 'bottom top', scrub: true },
  });
}

/* ---------- practice timer ---------- */
const timer = document.querySelector('.timer');
if (timer) {
  const clock = timer.querySelector('.timer__clock');
  const ring = timer.querySelector('.timer__progress');
  const status = timer.querySelector('.timer__status');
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

  timer.querySelectorAll('[data-sit]').forEach((btn) =>
    btn.addEventListener('click', () => start(Number(btn.dataset.sit))));
  timer.querySelector('[data-end]').addEventListener('click', reset);
  reset();
}
