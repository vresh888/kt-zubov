import preact from '@preact/preset-vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Относительные пути: приложение работает из любой папки на GitHub Pages.
  base: './',
  plugins: [preact()],
  test: { environment: 'node' },
});
