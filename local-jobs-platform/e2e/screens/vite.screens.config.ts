import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig, mergeConfig, type Plugin } from 'vite';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import baseConfig from '../../vite.config';
import tailwindBase from '../../tailwind.config.js';

/**
 * Screenshot-only build (never shipped):
 * - entry wraps App in a QueryClientProvider (S4 adds the real one);
 * - src/services/firebase-auth.ts is replaced by a local mock, so no Firebase traffic;
 * - the API base points at a fake host that Playwright fulfils;
 * - Tailwind also scans this folder, so the harness entry's classes are generated.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const firebaseMock = path.resolve(here, 'firebase-auth.mock.ts');

const swapFirebaseService: Plugin = {
  name: 's3-screens-firebase-mock',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.includes('firebase-auth')) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved && resolved.id.endsWith(`${path.sep}src${path.sep}services${path.sep}firebase-auth.ts`) ? firebaseMock : null;
  },
};

const swapEntry: Plugin = {
  name: 's3-screens-entry',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace('/src/main.tsx', '/e2e/screens/main.screens.tsx'),
  },
};

const tailwindScreens = {
  ...tailwindBase,
  content: [path.join(root, 'index.html'), path.join(root, 'src/**/*.{ts,tsx}'), path.join(here, '*.tsx')],
};

export default defineConfig((env) =>
  mergeConfig(baseConfig(env), {
    root,
    plugins: [swapFirebaseService, swapEntry],
    define: { 'import.meta.env.VITE_API_URL': JSON.stringify('http://api.mock.invalid') },
    css: { postcss: { plugins: [tailwindcss(tailwindScreens), autoprefixer()] } },
    build: { outDir: path.join(root, 'node_modules/.cache/s3-screens-dist'), emptyOutDir: true },
    preview: { port: 4178, strictPort: true },
  })
);
