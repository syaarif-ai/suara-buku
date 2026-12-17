import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // relative paths so the build works at https://<user>.github.io/<repo>/ whatever the repo is called
  base: './',
  plugins: [react()],
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
