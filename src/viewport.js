// On phones the browser's address bar slides in and out while you scroll, which changes
// the window height. If the full-screen scenes followed it, they would stretch and
// re-lay-out mid-scroll. So on touch screens they are sized to the tallest viewport
// (the bar hidden) and only re-laid-out when the width changes, e.g. on rotation.

export const touch = window.matchMedia('(pointer: coarse)').matches;

const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
document.documentElement.append(probe);

export function stageSize() {
  const w = window.innerWidth;
  const h = touch ? Math.max(probe.offsetHeight, window.innerHeight) : window.innerHeight;
  return { w, h };
}

export function onStageResize(fn) {
  let lastW = window.innerWidth;
  window.addEventListener('resize', () => {
    if (touch && window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    fn();
  });
}
