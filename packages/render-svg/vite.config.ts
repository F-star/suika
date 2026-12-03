import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'renderSvg',
      fileName: (format) => `render-svg.${format}.js`,
    },
  },
});
