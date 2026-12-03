import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'renderCanvas',
      fileName: (format) => `render-canvas.${format}.js`,
    },
  },
});
