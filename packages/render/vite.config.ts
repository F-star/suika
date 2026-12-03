import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'render',
      fileName: (format) => `render.${format}.js`,
    },
  },
});
