import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => {
  // A build always ships React's production code (and the JSX transform that goes with it), whatever NODE_ENV the
  // caller has: vitest sets it to 'test', and a build made under it kept the development JSX with the author's source
  // paths in the output (9.0.1). Set before Vite reads the mode.
  if (command === 'build') process.env.NODE_ENV = 'production';
  return {
    plugins: [react()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
    server: {
      proxy: {
        '/api': 'http://localhost:3850',
      },
    },
  };
});
