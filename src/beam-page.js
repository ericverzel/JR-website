import { createBeam } from './beam.js';

// The standalone prototype page (hero-beam.html).
const beam = createBeam(document.querySelector('.beam-field'));
const start = performance.now();
const loop = () => { beam?.render((performance.now() - start) / 1000); requestAnimationFrame(loop); };
loop();
