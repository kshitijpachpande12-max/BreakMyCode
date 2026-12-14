import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import analyzeHandler from './api/analyze.js';

function readJsonBody(req, limit = 300000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error('Request body is too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Request body is not valid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/**
 * Serve /api/analyze locally with the real serverless handler, so `npm run dev`
 * does not require the Vercel CLI. Production still uses api/analyze.js.
 */
function devApiPlugin() {
  return {
    name: 'breakmycode-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/analyze', async (req, res) => {
        let body = {};
        try {
          body = await readJsonBody(req);
        } catch (error) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ error: error.message }));
          return;
        }

        const fakeRes = {
          statusCode: 200,
          headers: new Map(),
          setHeader(name, value) {
            this.headers.set(String(name).toLowerCase(), value);
          },
          getHeader(name) {
            return this.headers.get(String(name).toLowerCase());
          },
          status(code) {
            this.statusCode = code;
            return this;
          },
          end(payload = '') {
            if (res.writableEnded) return;
            res.statusCode = this.statusCode;
            for (const [name, value] of this.headers) res.setHeader(name, value);
            res.end(payload);
          },
        };

        try {
          await analyzeHandler({ method: req.method, body, headers: req.headers }, fakeRes);
        } catch (error) {
          if (!res.writableEnded) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: error.message || 'Unexpected dev server error.' }));
          }
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('LLM_')) process.env[key] ??= value;
  }

  return {
    plugins: [react(), devApiPlugin()],
    worker: {
      format: 'es',
    },
    build: {
      // Emit the worker as a real file instead of a data: URL, which some
      // browsers handle inconsistently for module workers.
      assetsInlineLimit: 0,
    },
  };
});
