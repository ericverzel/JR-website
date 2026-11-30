import { defineConfig } from 'vite';

// Served from GitHub Pages at /JR-website/; the dev server stays at the root.
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/JR-website/' : '/',
}));
