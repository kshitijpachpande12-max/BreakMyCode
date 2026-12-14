import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  worker: {
    format: 'es',
  },
  build: {
    // Emit the worker as a real file instead of a data: URL, which some
    // browsers handle inconsistently for module workers.
    assetsInlineLimit: 0,
  },
});
