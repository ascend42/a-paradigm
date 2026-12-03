import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
// #audit-shipped: records what Rollup inlines into dist (copied into paradigm's dist/sentinel-ui)
import { recordViteInputs } from '../../../scripts/record-bundle-inputs.mjs';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), recordViteInputs(__dirname, 'vite')],
  root: __dirname,
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  server: {
    port: parseInt(process.env.PORT || '3838', 10),
    open: false, // CLI will handle opening
    proxy: {
      '/api': {
        target: 'http://localhost:3838',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
  define: {
    __PARADIGM_VERSION__: JSON.stringify(process.env.npm_package_version || '0.1.0'),
  },
});
