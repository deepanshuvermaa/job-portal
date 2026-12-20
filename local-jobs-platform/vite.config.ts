import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { siteMeta } from './build/siteMeta';

/** Stamps public/sw.js with a hash of the emitted file names, so each deploy gets its own cache. */
function serviceWorkerVersion(): Plugin {
  let buildId = 'dev';
  return {
    name: 'sw-version',
    apply: 'build',
    generateBundle(_options, bundle) {
      buildId = createHash('sha256').update(Object.keys(bundle).sort().join('|')).digest('hex').slice(0, 12);
    },
    writeBundle(options) {
      const file = join(options.dir ?? 'dist', 'sw.js');
      writeFileSync(file, readFileSync(file, 'utf8').replaceAll('__BUILD_ID__', buildId));
    },
  };
}

/** Groups third-party code that changes rarely, so app deploys don't bust its cache. */
function vendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined;
  if (/[\\/]node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
  if (id.includes('@tanstack')) return 'vendor-query';
  if (/[\\/]node_modules[\\/](@firebase|firebase)[\\/]/.test(id)) return 'vendor-firebase';
  return undefined;
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const productionBuild = command === 'build' && mode === 'production';
  const base = env.VITE_BASE_PATH || '/';
  // docs/runbooks/railway.env.example marks every value to fill with CHANGE_ME; never bake one into the site.
  const unfilled = productionBuild ? Object.keys(env).filter(key => /change_me/i.test(env[key])) : [];
  if (unfilled.length) throw new Error(`Still a CHANGE_ME placeholder (railway.env.example): ${unfilled.join(', ')}`);

  return {
    // Railway serves the app at the domain root. VITE_BASE_PATH is only for the rare sub-path deploy.
    base,
    plugins: [
      react(),
      serviceWorkerVersion(),
      siteMeta({
        siteUrl: env.VITE_SITE_URL,
        base,
        production: productionBuild,
        robotsTemplate: readFileSync(join(__dirname, 'build/robots.template.txt'), 'utf8'),
      }),
    ],
    worker: {
      format: 'es',
    },
    esbuild: {
      drop: mode === 'production' ? ['console', 'debugger'] : [],
    },
    build: {
      rollupOptions: {
        output: { manualChunks: vendorChunk },
      },
      minify: 'esbuild',
      sourcemap: false,
    },
    server: {
      hmr: {
        overlay: false,
      },
    },
  };
});
