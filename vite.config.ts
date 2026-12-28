import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    watch: { ignored: ['**/src-tauri/**', '**/dev-data/**', '**/build/**', '**/mockup/**', '**/docs/**'] },
  },
  plugins: [
    {
      name: 'dev-data',
      configureServer(server) {
        server.middlewares.use('/dev-data', (req, res, next) => {
          const name = path.basename((req.url || '').split('?')[0]);
          const dir = path.resolve(root, 'dev-data');
          const file = path.resolve(dir, name);
          if (!file.startsWith(dir) || !fs.existsSync(file)) return next();
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          fs.createReadStream(file).pipe(res as any);
        });
      },
    },
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
