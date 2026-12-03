import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'renderPixi',
      fileName: (format) => `render-pixi.${format}.js`,
    },
  },
});
