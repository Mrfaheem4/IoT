import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// The counting rule, SHA-256, hash chain and record schema are shared with the
// web dashboard and its Node tests (web/dashboard/js), so the app imports them
// from there instead of keeping a second copy.
const shared = path.resolve(import.meta.dirname, '../web/dashboard/js');

// Those files are UMD. A bundler would take the CommonJS branch, so hide `module` and `require` and
// let them attach to self.ECS, as they do in a <script> tag. This keeps dev and build the same.
const umdAsGlobal = {
  name: 'umd-as-global',
  enforce: 'pre',
  transform(code, id) {
    if (!id.startsWith(shared.replaceAll('\\', '/'))) return null;
    return { code: `(function (module, require) {${code}\n})();\nexport {};\n`, map: null };
  }
};

export default defineConfig({
  base: './',
  plugins: [umdAsGlobal, react(), tailwindcss()],
  resolve: { alias: { '@shared': shared } },
  server: { host: '127.0.0.1', port: 5174, strictPort: true, fs: { allow: ['..'] } },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 }
});
